using Microsoft.EntityFrameworkCore;
using TicketService.Data;

namespace TicketService.Tickets;

/// <summary>
/// Issues tickets for paid orders that have none: those paid before tickets existed, or by an older
/// version of this service during an update. A new payment always gets its tickets immediately.
/// </summary>
public sealed partial class MissingTickets(
    TicketDbContext database, TicketIssuer issuer, ILogger<MissingTickets> logger)
{
    public async Task<int> IssueAsync(CancellationToken cancellationToken)
    {
        // No limit is needed: the ticket quota bounds how many paid orders exist.
        var orderIds = await database.Orders
            .Where(order => order.Status == OrderStatus.Paid
                && !database.IssuedTickets.Any(ticket => ticket.OrderId == order.Id))
            .Select(order => order.Id)
            .ToListAsync(cancellationToken);

        var issued = 0;
        foreach (var orderId in orderIds)
        {
            try
            {
                await issuer.IssueAsync(orderId, cancellationToken);
                issued++;
                LogIssued(logger, orderId);
            }
            catch (Exception exception) when (!cancellationToken.IsCancellationRequested)
            {
                // One broken order must not keep the others waiting. Another copy of the service may
                // also have been faster, and then the next run no longer finds this order.
                LogFailed(logger, exception, orderId);
            }

            database.ChangeTracker.Clear();
        }

        return issued;
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Issued the missing tickets of order {OrderId}")]
    private static partial void LogIssued(ILogger logger, Guid orderId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Could not issue the missing tickets of order {OrderId}")]
    private static partial void LogFailed(ILogger logger, Exception exception, Guid orderId);
}

public sealed partial class MissingTicketsWorker(IServiceScopeFactory scopes, ILogger<MissingTicketsWorker> logger)
    : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromSeconds(30);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval);
        do
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<MissingTickets>().IssueAsync(stoppingToken);
            }
            catch (Exception exception) when (!stoppingToken.IsCancellationRequested)
            {
                // One failed run must not stop the worker for good.
                LogRunFailed(logger, exception);
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Looking for missing tickets failed and will be repeated")]
    private static partial void LogRunFailed(ILogger logger, Exception exception);
}
