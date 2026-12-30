using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TicketService.Common;
using TicketService.Data;
using TicketService.Payments;

namespace TicketService.Orders;

/// <summary>What a customer holding a checkout token can do with their order.</summary>
public sealed partial class OrderCheckout(
    TicketDbContext database,
    CheckoutTokens tokens,
    IPaymentClient payments,
    IOptions<CheckoutOptions> options,
    TimeProvider time,
    ILogger<OrderCheckout> logger)
{
    /// <summary>A wrong token and an unknown order look the same, so order IDs cannot be probed.</summary>
    public async Task<Order> GetAsync(Guid orderId, string token, CancellationToken cancellationToken)
    {
        var order = await FindAsync(orderId, cancellationToken);
        if (order is null || !tokens.IsValid(token, order.CheckoutTokenHash, order.TokenKeyId))
        {
            throw ApiException.NotFound("ORDER_NOT_FOUND", "This order does not exist or belongs to another session.");
        }

        return time.GetUtcNow() < order.CreatedAt + options.Value.ViewingTime
            ? order
            : throw ApiException.Unauthorized("CHECKOUT_SESSION_ENDED", "This checkout session has ended.");
    }

    public bool CanPay(Order order) =>
        order.Status == OrderStatus.PendingPayment && time.GetUtcNow() < order.ExpiresAt;

    /// <summary>Registers the payment once. Repeating the call returns the same payment.</summary>
    public async Task<Guid> StartPaymentAsync(Guid orderId, string token, CancellationToken cancellationToken)
    {
        var order = await GetAsync(orderId, token, cancellationToken);
        // Also after the deadline: a payment started in time may still succeed, and telling the
        // customer to order again could make them pay twice. The Payment Service enforces the deadline.
        if (order.Status != OrderStatus.Expired && order.PaymentId is { } registered)
        {
            return registered;
        }

        if (!CanPay(order))
        {
            throw Expired();
        }

        var paymentId = await RegisterAsync(order, cancellationToken);
        return await StorePaymentIdAsync(orderId, paymentId, cancellationToken);
    }

    /// <summary>Always sends the values stored on the order, so every repeat is identical.</summary>
    public static PaymentRegistration RegistrationFor(Order order) => new(
        order.TotalMinor,
        order.Currency,
        order.ExpiresAt,
        Convert.ToHexStringLower(order.CheckoutTokenHash));

    private async Task<Guid> RegisterAsync(Order order, CancellationToken cancellationToken)
    {
        try
        {
            return await payments.RegisterAsync(order.Id, RegistrationFor(order), cancellationToken);
        }
        catch (PaymentServiceUnavailableException exception)
        {
            LogRegistrationFailed(logger, exception, order.Id);
            throw ApiException.Unavailable(
                "PAYMENT_UNAVAILABLE", "Payments are unavailable right now. Your tickets are still held.");
        }
    }

    private async Task<Guid> StorePaymentIdAsync(Guid orderId, Guid paymentId, CancellationToken cancellationToken)
    {
        await database.Orders
            .Where(order => order.Id == orderId
                && order.Status == OrderStatus.PendingPayment && order.PaymentId == null)
            .ExecuteUpdateAsync(set => set.SetProperty(order => order.PaymentId, paymentId), cancellationToken);

        // Another request, the payment event or the expiry worker may have been faster.
        var current = await FindAsync(orderId, cancellationToken);
        return current is { Status: not OrderStatus.Expired, PaymentId: { } stored } ? stored : throw Expired();
    }

    private Task<Order?> FindAsync(Guid orderId, CancellationToken cancellationToken) =>
        database.Orders.AsNoTracking()
            .Include(order => order.Items).ThenInclude(item => item.TicketType)
            .SingleOrDefaultAsync(order => order.Id == orderId, cancellationToken);

    private static ApiException Expired() => ApiException.Conflict(
        "ORDER_EXPIRED", "The time to pay has run out. Please start a new order.");

    [LoggerMessage(Level = LogLevel.Warning, Message = "Could not register a payment for order {OrderId}")]
    private static partial void LogRegistrationFailed(ILogger logger, Exception exception, Guid orderId);
}
