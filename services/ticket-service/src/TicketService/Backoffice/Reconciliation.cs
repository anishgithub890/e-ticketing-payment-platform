using Microsoft.EntityFrameworkCore;
using TicketService.Common;
using TicketService.Data;

namespace TicketService.Backoffice;

public sealed record CountAndTotal(long Count, long TotalMinor);

/// <summary>A part is null when its service did not answer.</summary>
public sealed record ReconciliationResponse(
    string Status, DateTimeOffset Cutoff, CountAndTotal Orders, CountAndTotal? Transactions, CountAndTotal? Ledger,
    bool? IsLedgerBalanced, long? UndeliveredEvents, long? OldestUndeliveredSeconds);

public static class ReconciliationStatus
{
    public const string Matched = "MATCHED";
    public const string InProgress = "IN_PROGRESS";
    public const string Mismatch = "MISMATCH";
    public const string Unavailable = "UNAVAILABLE";
}

/// <summary>Compares paid orders, transactions and ledger revenue up to one shared point in time.</summary>
public sealed partial class Reconciliation(
    TicketDbContext database, PaymentReportClient payments, LedgerReportClient ledger, TimeProvider time,
    ILogger<Reconciliation> logger)
{
    private const string RevenueAccount = "4000";

    // Delivery takes seconds. After this time an event is stuck, for example because it is refused.
    private const long StuckAfterSeconds = 300;

    // Payments still on their way to the other services are not counted as missing.
    private static readonly TimeSpan CutoffDelay = TimeSpan.FromSeconds(30);

    public async Task<ReconciliationResponse> CompareAsync(CancellationToken cancellationToken)
    {
        var cutoff = DateTimeOffset.FromUnixTimeMilliseconds((time.GetUtcNow() - CutoffDelay).ToUnixTimeMilliseconds());

        // First, because an event that is delivered by now must also show up in the reads below.
        var summary = await TryAsync(() => payments.SummariseAsync(cutoff, cancellationToken));
        var balance = await TryAsync(() => ledger.TrialBalanceAsync(cutoff, cancellationToken));
        var orders = await PaidOrdersAsync(cutoff, cancellationToken);

        var transactions = summary is null ? null : new CountAndTotal(summary.TransactionCount, summary.TotalMinor);
        var revenue = balance is null ? null : new CountAndTotal(
            balance.JournalCount,
            balance.Accounts.Where(account => account.Code == RevenueAccount).Sum(account => account.BalanceMinor));
        return new ReconciliationResponse(
            StatusOf(orders, transactions, revenue, balance?.IsBalanced, summary?.OldestUndeliveredSeconds),
            cutoff, orders, transactions, revenue, balance?.IsBalanced,
            summary?.UndeliveredEvents, summary?.OldestUndeliveredSeconds);
    }

    public static string StatusOf(
        CountAndTotal orders, CountAndTotal? transactions, CountAndTotal? ledger, bool? isBalanced, long? oldestUndeliveredSeconds)
    {
        if (transactions is null || ledger is null)
        {
            return ReconciliationStatus.Unavailable;
        }

        if (isBalanced != true)
        {
            return ReconciliationStatus.Mismatch;
        }

        if (orders == transactions && transactions == ledger)
        {
            return ReconciliationStatus.Matched;
        }

        return oldestUndeliveredSeconds <= StuckAfterSeconds ? ReconciliationStatus.InProgress : ReconciliationStatus.Mismatch;
    }

    private async Task<CountAndTotal> PaidOrdersAsync(DateTimeOffset cutoff, CancellationToken cancellationToken)
    {
        var paid = await database.Orders
            .Where(order => order.Status == OrderStatus.Paid && order.PaidAt <= cutoff)
            .GroupBy(_ => 1)
            .Select(group => new { Count = group.LongCount(), Total = group.Sum(order => order.TotalMinor) })
            .SingleOrDefaultAsync(cancellationToken);
        return new CountAndTotal(paid?.Count ?? 0, paid?.Total ?? 0);
    }

    // One service being down must not hide the numbers of the others.
    private async Task<T?> TryAsync<T>(Func<Task<T>> read)
        where T : class
    {
        try
        {
            return await read();
        }
        catch (ApiException exception) when (exception.Status == StatusCodes.Status503ServiceUnavailable)
        {
            LogMissing(logger, exception);
            return null;
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Reconciliation is incomplete because a service did not answer")]
    private static partial void LogMissing(ILogger logger, Exception exception);
}
