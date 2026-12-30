using Microsoft.EntityFrameworkCore;
using Npgsql;
using TicketService.Common;
using TicketService.Data;
using TicketService.Tickets;

namespace TicketService.Orders;

/// <summary>Marks an order as paid, moves its stock and issues its tickets, all or nothing. Safe to call any number of times with the same event.</summary>
public sealed partial class PaymentEventReceiver(
    TicketDbContext database, TicketStock stock, TicketIssuer tickets, ILogger<PaymentEventReceiver> logger)
{
    public async Task<PaymentEventResult> ApplyAsync(PaymentEvent paymentEvent, CancellationToken cancellationToken)
    {
        var received = PaymentEventRules.Read(paymentEvent);
        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        if (await TryAcceptAsync(received, cancellationToken))
        {
            await stock.MarkSoldAsync(received.OrderId, cancellationToken);
            await tickets.IssueAsync(received.OrderId, cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return new PaymentEventResult(received.OrderId, OrderStatus.Paid);
        }

        await transaction.RollbackAsync(cancellationToken);
        return await ExplainAsync(received, cancellationToken);
    }

    /// <summary>
    /// One statement checks and changes the order, so of several simultaneous events only one succeeds.
    /// The stored payment ID may still be empty: the payment can succeed before that ID was saved.
    /// </summary>
    private async Task<bool> TryAcceptAsync(AcceptedPaymentEvent received, CancellationToken cancellationToken)
    {
        try
        {
            var updated = await database.Orders
                .Where(order => order.Id == received.OrderId
                    && order.Status == OrderStatus.PendingPayment
                    && order.TotalMinor == received.AmountMinor
                    && order.Currency == received.Currency
                    && (order.PaymentId == null || order.PaymentId == received.PaymentId))
                .ExecuteUpdateAsync(
                    set => set
                        .SetProperty(order => order.Status, OrderStatus.Paid)
                        .SetProperty(order => order.PaymentId, received.PaymentId)
                        .SetProperty(order => order.PaidAt, received.OccurredAt),
                    cancellationToken);
            if (updated == 0)
            {
                return false;
            }

            database.PaymentEvents.Add(received);
            await database.SaveChangesAsync(cancellationToken);
            return true;
        }
        catch (Exception exception) when (IsUniqueViolation(exception))
        {
            // This event, payment or transaction already belongs to a different order.
            return false;
        }
    }

    private async Task<PaymentEventResult> ExplainAsync(
        AcceptedPaymentEvent received, CancellationToken cancellationToken)
    {
        var order = await database.Orders.AsNoTracking()
            .SingleOrDefaultAsync(found => found.Id == received.OrderId, cancellationToken)
            ?? throw ApiException.NotFound("ORDER_NOT_FOUND", "The order does not exist.");
        var accepted = await database.PaymentEvents.AsNoTracking()
            .SingleOrDefaultAsync(found => found.OrderId == received.OrderId, cancellationToken);

        if (order.Status == OrderStatus.Paid && IsRepeat(order, accepted, received))
        {
            return new PaymentEventResult(order.Id, order.Status);
        }

        if (order.Status == OrderStatus.Expired && MatchesOrder(order, received))
        {
            LogPaidAfterExpiry(logger, order.Id, received.PaymentId);
            throw ApiException.Conflict("ORDER_STATE_CONFLICT", "The order has already expired.");
        }

        LogConflict(logger, received.EventId, order.Id);
        throw ApiException.Conflict("EVENT_CONFLICT", "The event does not match the order.");
    }

    /// <summary>
    /// Every fact must be equal. An order paid before events were stored has only its own facts to compare.
    /// </summary>
    private static bool IsRepeat(Order order, AcceptedPaymentEvent? accepted, AcceptedPaymentEvent received) =>
        accepted is not null
            ? accepted == received
            : MatchesOrder(order, received)
                && order.PaidAt is { } paidAt && PaymentEventRules.WholeMilliseconds(paidAt) == received.OccurredAt;

    private static bool MatchesOrder(Order order, AcceptedPaymentEvent received) =>
        order.TotalMinor == received.AmountMinor && order.Currency == received.Currency
        && (order.PaymentId is null || order.PaymentId == received.PaymentId);

    private static bool IsUniqueViolation(Exception exception) =>
        (exception as PostgresException ?? exception.InnerException as PostgresException)?.SqlState
            == PostgresErrorCodes.UniqueViolation;

    [LoggerMessage(Level = LogLevel.Critical,
        Message = "Payment {PaymentId} succeeded for expired order {OrderId}. This should be impossible")]
    private static partial void LogPaidAfterExpiry(ILogger logger, Guid orderId, Guid paymentId);

    [LoggerMessage(Level = LogLevel.Error, Message = "Payment event {EventId} does not match order {OrderId}")]
    private static partial void LogConflict(ILogger logger, Guid eventId, Guid orderId);
}
