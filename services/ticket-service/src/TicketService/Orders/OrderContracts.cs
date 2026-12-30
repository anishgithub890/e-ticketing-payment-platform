namespace TicketService.Orders;

public sealed record OrderItemRequest(string Code, int Quantity);

/// <summary>There is no price here on purpose. A request that contains one is rejected.</summary>
public sealed record CreateOrderRequest(IReadOnlyList<OrderItemRequest> Items);

public sealed record OrderItemResponse(string Code, string Name, int Quantity, long UnitPriceMinor);

public sealed record OrderResponse(
    Guid OrderId,
    string Status,
    bool CanPay,
    IReadOnlyList<OrderItemResponse> Items,
    long TotalMinor,
    string Currency,
    DateTimeOffset ExpiresAt,
    DateTimeOffset ServerTime,
    Guid? PaymentId,
    string? CheckoutToken);

public sealed record OrderPaymentResponse(Guid PaymentId);

public sealed record PaymentEvent(
    Guid EventId, string Type, DateTimeOffset OccurredAt, string? CorrelationId, PaymentEventData Data);

public sealed record PaymentEventData(
    Guid PaymentId,
    Guid OrderId,
    Guid TransactionId,
    string TransactionNo,
    long AmountMinor,
    string Currency,
    string Method);

public sealed record PaymentEventResult(Guid OrderId, string Status);
