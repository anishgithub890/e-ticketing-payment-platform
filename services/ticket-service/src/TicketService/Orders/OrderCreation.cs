using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TicketService.Common;
using TicketService.Data;

namespace TicketService.Orders;

public sealed record CreatedOrder(Order Order, string CheckoutToken, bool IsReplay);

public sealed class OrderCreation(
    TicketDbContext database,
    TicketStock stock,
    CheckoutTokens tokens,
    IOptions<CheckoutOptions> options,
    TimeProvider time)
{
    public async Task<CreatedOrder> CreateAsync(
        CreateOrderRequest request, Guid idempotencyKey, CancellationToken cancellationToken)
    {
        OrderRequestRules.Validate(request);
        var types = await LoadTypesAsync(request, cancellationToken);
        var order = Price(request, types, idempotencyKey);

        // Disposing without a commit rolls back both the order and any reservation.
        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);

        // The order goes in before stock is touched. A simultaneous retry with the same key waits
        // here for the first request, then gets its order instead of a false "sold out".
        if (!await TryInsertAsync(order, cancellationToken))
        {
            await transaction.RollbackAsync(cancellationToken);
            return await ReplayAsync(idempotencyKey, order.RequestHash, cancellationToken);
        }

        if (await stock.ReserveAsync(order.Items, cancellationToken) is { } shortTypeId)
        {
            await transaction.RollbackAsync(cancellationToken);
            throw await InsufficientStockAsync(shortTypeId, cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        return new CreatedOrder(
            await FindAsync(found => found.Id == order.Id, cancellationToken), TokenFor(order), IsReplay: false);
    }

    private async Task<Dictionary<string, TicketType>> LoadTypesAsync(
        CreateOrderRequest request, CancellationToken cancellationToken)
    {
        var codes = request.Items.Select(item => item.Code).ToArray();
        var types = await database.TicketTypes.AsNoTracking()
            .Where(type => codes.Contains(type.Code))
            .ToDictionaryAsync(type => type.Code, cancellationToken);
        return types.Count == codes.Length
            ? types
            : throw OrderRequestRules.Invalid(["One of the ticket types does not exist."]);
    }

    /// <summary>The only place where a price is decided. It always comes from the database.</summary>
    private Order Price(CreateOrderRequest request, Dictionary<string, TicketType> types, Guid idempotencyKey)
    {
        var orderId = Guid.NewGuid();
        var now = time.GetUtcNow();
        var items = request.Items
            .Select(item => new OrderItem
            {
                OrderId = orderId,
                TicketTypeId = types[item.Code].Id,
                Quantity = item.Quantity,
                UnitPriceMinor = types[item.Code].PriceMinor,
            })
            .ToList();
        var keyId = tokens.CurrentKeyId;

        return new Order
        {
            Id = orderId,
            Status = OrderStatus.PendingPayment,
            TotalMinor = items.Sum(item => checked(item.Quantity * item.UnitPriceMinor)),
            Currency = types.Values.First().Currency,
            IdempotencyKey = idempotencyKey,
            RequestHash = OrderRequestRules.Fingerprint(request),
            CheckoutTokenHash = CheckoutTokens.Hash(tokens.Derive(orderId, keyId)!),
            TokenKeyId = keyId,
            ExpiresAt = DropFractionalSecond(now + options.Value.ReservationTime),
            CreatedAt = now,
            Items = items,
        };
    }

    // The column keeps whole seconds and would otherwise round up, making the hold longer than promised.
    private static DateTimeOffset DropFractionalSecond(DateTimeOffset value) =>
        value.AddTicks(-(value.Ticks % TimeSpan.TicksPerSecond));

    private async Task<bool> TryInsertAsync(Order order, CancellationToken cancellationToken)
    {
        var inserted = await database.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO orders (id, status, total_minor, currency, idempotency_key, request_hash,
                                checkout_token_hash, token_key_id, expires_at, created_at)
            VALUES ({order.Id}, {order.Status}, {order.TotalMinor}, {order.Currency}, {order.IdempotencyKey},
                    {order.RequestHash}, {order.CheckoutTokenHash}, {order.TokenKeyId}, {order.ExpiresAt},
                    {order.CreatedAt})
            ON CONFLICT (idempotency_key) DO NOTHING
            """,
            cancellationToken);
        if (inserted == 0)
        {
            return false;
        }

        database.OrderItems.AddRange(order.Items);
        await database.SaveChangesAsync(cancellationToken);
        return true;
    }

    private async Task<CreatedOrder> ReplayAsync(
        Guid idempotencyKey, byte[] requestHash, CancellationToken cancellationToken)
    {
        var existing = await FindAsync(order => order.IdempotencyKey == idempotencyKey, cancellationToken);
        if (!CryptographicOperations.FixedTimeEquals(existing.RequestHash, requestHash))
        {
            throw ApiException.Invalid(
                "IDEMPOTENCY_KEY_REUSED", "This request key was already used for a different order.");
        }

        return new CreatedOrder(existing, TokenFor(existing), IsReplay: true);
    }

    private Task<Order> FindAsync(
        System.Linq.Expressions.Expression<Func<Order, bool>> condition, CancellationToken cancellationToken) =>
        database.Orders.AsNoTracking()
            .Include(order => order.Items).ThenInclude(item => item.TicketType)
            .SingleAsync(condition, cancellationToken);

    /// <summary>Uses the order's own key, so a retry after a key rotation still returns the same token.</summary>
    private string TokenFor(Order order)
    {
        var token = tokens.Derive(order.Id, order.TokenKeyId);
        return token is not null && tokens.IsValid(token, order.CheckoutTokenHash, order.TokenKeyId)
            ? token
            : throw ApiException.Conflict(
                "CHECKOUT_SESSION_ENDED", "This checkout session has ended. Please start a new order.");
    }

    private async Task<ApiException> InsufficientStockAsync(short ticketTypeId, CancellationToken cancellationToken)
    {
        var left = await database.TicketTypes
            .Where(type => type.Id == ticketTypeId)
            .Select(type => new
            {
                type.Name,
                Count = type.Inventory!.Quota - type.Inventory.Reserved - type.Inventory.Sold,
            })
            .SingleAsync(cancellationToken);
        var message = left.Count > 0
            ? $"Only {left.Count} {left.Name} left."
            : $"{left.Name} tickets are sold out.";
        return ApiException.Conflict("INSUFFICIENT_STOCK", message);
    }
}
