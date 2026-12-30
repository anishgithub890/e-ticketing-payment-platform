using Microsoft.EntityFrameworkCore;
using Npgsql;
using TicketService.Common;
using TicketService.Data;

namespace TicketService.Orders;

/// <summary>Marks an order as paid. Safe to call any number of times with the same event.</summary>
public sealed partial class PaymentEventReceiver(
    TicketDbContext database, TicketStock stock, ILogger<PaymentEventReceiver> logger)
{
    private const string PaymentSucceeded = "payment.succeeded";

    public async Task<PaymentEventResult> ApplyAsync(PaymentEvent paymentEvent, CancellationToken cancellationToken)
    {
        if (paymentEvent.Type != PaymentSucceeded || paymentEvent.Data is null)
        {
            throw ApiException.Invalid("UNSUPPORTED_EVENT", "This event type is not supported.");
        }

        var orderId = paymentEvent.Data.OrderId;
        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        if (await TryMarkPaidAsync(paymentEvent, cancellationToken))
        {
            await stock.MarkSoldAsync(orderId, cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return new PaymentEventResult(orderId, OrderStatus.Paid);
        }

        await transaction.RollbackAsync(cancellationToken);
        return await ExplainAsync(paymentEvent, cancellationToken);
    }

    /// <summary>
    /// One statement checks and changes the order, so of several simultaneous events only one succeeds.
    /// The stored payment ID may still be empty: the payment can succeed before that ID was saved.
    /// </summary>
    private async Task<bool> TryMarkPaidAsync(PaymentEvent paymentEvent, CancellationToken cancellationToken)
    {
        var data = paymentEvent.Data;
        var paidAt = paymentEvent.OccurredAt.ToUniversalTime();
        try
        {
            var updated = await database.Orders
                .Where(order => order.Id == data.OrderId
                    && order.Status == OrderStatus.PendingPayment
                    && order.TotalMinor == data.AmountMinor
                    && order.Currency == data.Currency
                    && (order.PaymentId == null || order.PaymentId == data.PaymentId))
                .ExecuteUpdateAsync(
                    set => set
                        .SetProperty(order => order.Status, OrderStatus.Paid)
                        .SetProperty(order => order.PaymentId, data.PaymentId)
                        .SetProperty(order => order.PaidAt, paidAt),
                    cancellationToken);
            return updated == 1;
        }
        catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            // This payment already belongs to a different order.
            return false;
        }
    }

    private async Task<PaymentEventResult> ExplainAsync(PaymentEvent paymentEvent, CancellationToken cancellationToken)
    {
        var data = paymentEvent.Data;
        var order = await database.Orders.AsNoTracking()
            .SingleOrDefaultAsync(found => found.Id == data.OrderId, cancellationToken)
            ?? throw ApiException.NotFound("ORDER_NOT_FOUND", "The order does not exist.");

        var matches = order.TotalMinor == data.AmountMinor && order.Currency == data.Currency
            && (order.PaymentId is null || order.PaymentId == data.PaymentId);
        if (order.Status == OrderStatus.Paid && matches)
        {
            return new PaymentEventResult(order.Id, order.Status);
        }

        if (order.Status == OrderStatus.Expired && matches)
        {
            LogPaidAfterExpiry(logger, order.Id, data.PaymentId);
            throw ApiException.Conflict("ORDER_STATE_CONFLICT", "The order has already expired.");
        }

        LogConflict(logger, paymentEvent.EventId, order.Id);
        throw ApiException.Conflict("EVENT_CONFLICT", "The event does not match the order.");
    }

    [LoggerMessage(Level = LogLevel.Critical,
        Message = "Payment {PaymentId} succeeded for expired order {OrderId}. This should be impossible")]
    private static partial void LogPaidAfterExpiry(ILogger logger, Guid orderId, Guid paymentId);

    [LoggerMessage(Level = LogLevel.Error, Message = "Payment event {EventId} does not match order {OrderId}")]
    private static partial void LogConflict(ILogger logger, Guid eventId, Guid orderId);
}
