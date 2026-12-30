using System.Text.Json;
using TicketService.Common;

namespace TicketService.Backoffice;

public sealed class LedgerServiceOptions
{
    public const string Section = "LedgerService";

    public Uri? BaseUrl { get; init; }

    public string ClientId { get; init; } = "";

    public string ClientSecret { get; init; } = "";

    public bool IsComplete() => BaseUrl is not null && ClientId.Length > 0 && ClientSecret.Length > 0;
}

public sealed record TransactionResponse(
    Guid TransactionId, string TransactionNo, Guid PaymentId, Guid OrderId, string PaymentReference, string Method,
    long AmountMinor, string Currency, DateTimeOffset CompletedAt);

public sealed record JournalLineResponse(string AccountCode, string AccountName, string Direction, long AmountMinor);

public sealed record JournalResponse(
    Guid JournalId, Guid EventId, string EventType, Guid TransactionId, string TransactionNo, Guid OrderId,
    string Description, long AmountMinor, string Currency, DateTimeOffset OccurredAt, DateTimeOffset PostedAt,
    IReadOnlyList<JournalLineResponse> Lines);

public sealed record PaymentSummary(
    long TransactionCount, long TotalMinor, long UndeliveredEvents, long? OldestUndeliveredSeconds);

public sealed record AccountBalance(string Code, long BalanceMinor);

public sealed record TrialBalance(long JournalCount, bool IsBalanced, IReadOnlyList<AccountBalance> Accounts);

/// <summary>Reads the Payment Service's reports.</summary>
public sealed class PaymentReportClient(HttpClient http, IHttpContextAccessor context)
{
    private readonly ReportReader _reader = new(http, context, "Payment Service");

    public Task<PagedResponse<TransactionResponse>> ListTransactionsAsync(PageQuery page, CancellationToken token) =>
        _reader.ReadPageAsync<TransactionResponse>($"internal/transactions?{page}", token);

    public Task<PaymentSummary> SummariseAsync(DateTimeOffset before, CancellationToken token) =>
        _reader.ReadAsync<PaymentSummary>($"internal/summary?before={ReportReader.Format(before)}", token);
}

/// <summary>Reads the Ledger Service's reports. Its address is never public.</summary>
public sealed class LedgerReportClient(HttpClient http, IHttpContextAccessor context)
{
    private readonly ReportReader _reader = new(http, context, "Ledger Service");

    public Task<PagedResponse<JournalResponse>> ListJournalsAsync(PageQuery page, CancellationToken token) =>
        _reader.ReadPageAsync<JournalResponse>($"internal/journal-entries?{page}", token);

    public Task<TrialBalance> TrialBalanceAsync(DateTimeOffset before, CancellationToken token) =>
        _reader.ReadAsync<TrialBalance>($"internal/trial-balance?before={ReportReader.Format(before)}", token);
}

/// <summary>Any useless answer from another service becomes one clear 503 for the backoffice.</summary>
internal sealed class ReportReader(HttpClient http, IHttpContextAccessor contextAccessor, string serviceName)
{
    public static string Format(DateTimeOffset time) =>
        time.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", System.Globalization.CultureInfo.InvariantCulture);

    public async Task<T> ReadAsync<T>(string path, CancellationToken cancellationToken)
        where T : class
    {
        var body = await GetAsync<ApiResponse<T>>(path, cancellationToken);
        return body.Data ?? throw Unavailable(null);
    }

    public async Task<PagedResponse<T>> ReadPageAsync<T>(string path, CancellationToken cancellationToken)
    {
        var body = await GetAsync<PagedResponse<T>>(path, cancellationToken);
        return body is { Data: not null, Meta: not null } ? body : throw Unavailable(null);
    }

    private async Task<T> GetAsync<T>(string path, CancellationToken cancellationToken)
        where T : class
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        if (CorrelationId.Get(contextAccessor.HttpContext) is { } correlationId)
        {
            request.Headers.Add(CorrelationId.Header, correlationId);
        }

        try
        {
            using var response = await http.SendAsync(request, cancellationToken);
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<T>(cancellationToken) ?? throw Unavailable(null);
        }
        catch (Exception exception) when (
            exception is HttpRequestException or JsonException
            || (exception is OperationCanceledException && !cancellationToken.IsCancellationRequested))
        {
            throw Unavailable(exception);
        }
    }

    private ApiException Unavailable(Exception? cause) => new(
        StatusCodes.Status503ServiceUnavailable, "REPORT_UNAVAILABLE",
        $"The {serviceName} is not available right now.", inner: cause);
}
