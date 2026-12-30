using Microsoft.EntityFrameworkCore;
using TicketService.Data;
using TicketService.Payments;

namespace TicketService.Orders;

/// <summary>
/// Returns stock from orders that were not paid in time. Stock is released only after the
/// Payment Service confirms that the payment is cancelled and can therefore never succeed.
/// </summary>
public sealed partial class OrderExpiry(
    TicketDbContext database,
    TicketStock stock,
    IPaymentClient payments,
    TimeProvider time,
    ILogger<OrderExpiry> logger)
{
    public async Task<int> ExpireDueOrdersAsync(CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        // No limit is needed: every pending order holds stock, so the quota bounds how many exist.
        var due = await database.Orders.AsNoTracking()
            .Where(order => order.Status == OrderStatus.PendingPayment && order.ExpiresAt <= now)
            .OrderBy(order => order.ExpiresAt)
            .ToListAsync(cancellationToken);

        var expired = 0;
        foreach (var order in due)
        {
            try
            {
                expired += await ExpireAsync(order, cancellationToken) ? 1 : 0;
            }
            catch (PaymentServiceUnavailableException exception)
            {
                // Unknown outcome: keep the stock and try again on the next run.
                LogKeptReserved(logger, exception, order.Id);
            }
            catch (Exception exception) when (!cancellationToken.IsCancellationRequested)
            {
                // One broken order must not keep every later order from expiring.
                LogExpiryFailed(logger, exception, order.Id);
            }
        }

        return expired;
    }

    private async Task<bool> ExpireAsync(Order order, CancellationToken cancellationToken)
    {
        // Registering first covers orders whose payment was never registered. The cancelled payment
        // then stays behind, so a delayed registration cannot create one that is still payable.
        // No database transaction is open during these calls.
        var paymentId = await payments.RegisterAsync(
            order.Id, OrderCheckout.RegistrationFor(order), cancellationToken);
        if (!await payments.TryCancelAsync(paymentId, cancellationToken))
        {
            return false;
        }

        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        var updated = await database.Orders
            .Where(row => row.Id == order.Id && row.Status == OrderStatus.PendingPayment)
            .ExecuteUpdateAsync(set => set.SetProperty(row => row.Status, OrderStatus.Expired), cancellationToken);
        if (updated == 0)
        {
            return false;
        }

        await stock.ReleaseAsync(order.Id, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        LogExpired(logger, order.Id);
        return true;
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Order {OrderId} expired and its stock was released")]
    private static partial void LogExpired(ILogger logger, Guid orderId);

    [LoggerMessage(Level = LogLevel.Error, Message = "Order {OrderId} could not be expired and will be retried")]
    private static partial void LogExpiryFailed(ILogger logger, Exception exception, Guid orderId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Order {OrderId} keeps its stock: payment state is unknown")]
    private static partial void LogKeptReserved(ILogger logger, Exception exception, Guid orderId);
}

public sealed partial class OrderExpiryWorker(IServiceScopeFactory scopes, ILogger<OrderExpiryWorker> logger)
    : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromSeconds(5);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<OrderExpiry>().ExpireDueOrdersAsync(stoppingToken);
            }
            catch (Exception exception) when (!stoppingToken.IsCancellationRequested)
            {
                // One failed run must not stop the worker for good.
                LogRunFailed(logger, exception);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "The expiry run failed and will be repeated")]
    private static partial void LogRunFailed(ILogger logger, Exception exception);
}
