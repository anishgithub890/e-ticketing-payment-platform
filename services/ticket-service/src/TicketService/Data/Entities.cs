namespace TicketService.Data;

public static class OrderStatus
{
    public const string PendingPayment = "PENDING_PAYMENT";
    public const string Paid = "PAID";
    public const string Expired = "EXPIRED";
}

public sealed class TicketType
{
    public required short Id { get; init; }
    public required string Code { get; init; }
    public required string Name { get; init; }
    public required long PriceMinor { get; init; }
    public required string Currency { get; init; }
    public TicketInventory? Inventory { get; init; }
}

public sealed class TicketInventory
{
    public required short TicketTypeId { get; init; }
    public required int Quota { get; init; }
    public required int Reserved { get; init; }
    public required int Sold { get; init; }
}

public sealed class Order
{
    public required Guid Id { get; init; }
    public required string Status { get; init; }
    public required long TotalMinor { get; init; }
    public required string Currency { get; init; }
    public required Guid IdempotencyKey { get; init; }
    public required byte[] RequestHash { get; init; }
    public required byte[] CheckoutTokenHash { get; init; }
    public required string TokenKeyId { get; init; }
    public Guid? PaymentId { get; init; }
    public required DateTimeOffset ExpiresAt { get; init; }
    public required DateTimeOffset CreatedAt { get; init; }
    public DateTimeOffset? PaidAt { get; init; }
    public List<OrderItem> Items { get; init; } = [];
}

/// <summary>The event that made an order paid, exactly as it was accepted. Never changes.</summary>
public sealed record AcceptedPaymentEvent
{
    public required Guid EventId { get; init; }
    public required string EventType { get; init; }
    public required Guid OrderId { get; init; }
    public required Guid PaymentId { get; init; }
    public required Guid TransactionId { get; init; }
    public required string TransactionNo { get; init; }
    public required long AmountMinor { get; init; }
    public required string Currency { get; init; }
    public required string Method { get; init; }
    public required DateTimeOffset OccurredAt { get; init; }
}

public static class IssuedTicketStatus
{
    public const string Valid = "VALID";
}

/// <summary>One admission ticket. It never changes after it was issued.</summary>
public sealed class IssuedTicket
{
    public required Guid Id { get; init; }
    public required string TicketNo { get; init; }
    public required Guid OrderId { get; init; }
    public required short TicketTypeId { get; init; }
    public required int SequenceNo { get; init; }
    public required long UnitPriceMinor { get; init; }
    public required string Status { get; init; }
    public required string AdmissionToken { get; init; }
    public required DateTimeOffset IssuedAt { get; init; }
    public TicketType? TicketType { get; init; }
}

public sealed class AdminUser
{
    public required Guid Id { get; init; }
    public required string Username { get; init; }
    public required string PasswordHash { get; init; }
    public required DateTimeOffset CreatedAt { get; init; }
}

public sealed class OrderItem
{
    public required Guid OrderId { get; init; }
    public required short TicketTypeId { get; init; }
    public required int Quantity { get; init; }
    public required long UnitPriceMinor { get; init; }
    public TicketType? TicketType { get; init; }
}
