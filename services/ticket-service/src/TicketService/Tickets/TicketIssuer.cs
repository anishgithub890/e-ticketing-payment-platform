using System.Buffers.Text;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using TicketService.Data;

namespace TicketService.Tickets;

/// <summary>Creates one admission ticket for each purchased unit of a paid order.</summary>
public sealed class TicketIssuer(TicketDbContext database, TimeProvider time)
{
    // Without the letters I, L, O and U, which are easy to misread.
    private const string NumberAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    private const int NumberLength = 12;
    private const int TokenBytes = 32;

    /// <summary>
    /// Takes part in the caller's transaction, if there is one. Issuing an order a second time fails
    /// on the unique position of each ticket, so no order can ever get more tickets than it paid for.
    /// </summary>
    public async Task IssueAsync(Guid orderId, CancellationToken cancellationToken)
    {
        var items = await database.OrderItems.AsNoTracking()
            .Where(item => item.OrderId == orderId
                && database.Orders.Any(order => order.Id == orderId && order.Status == OrderStatus.Paid))
            .OrderBy(item => item.TicketTypeId)
            .ToListAsync(cancellationToken);
        if (items.Count == 0)
        {
            throw new InvalidOperationException($"Order {orderId} is not paid, so it cannot get tickets.");
        }

        var issuedAt = time.GetUtcNow();
        database.IssuedTickets.AddRange(items
            .SelectMany(item => Enumerable.Repeat(item, item.Quantity))
            .Select((item, index) => NewTicket(item, index + 1, issuedAt)));
        await database.SaveChangesAsync(cancellationToken);
    }

    private static IssuedTicket NewTicket(OrderItem item, int sequenceNo, DateTimeOffset issuedAt) => new()
    {
        Id = Guid.NewGuid(),
        TicketNo = $"TKT-{RandomNumberGenerator.GetString(NumberAlphabet, NumberLength)}",
        OrderId = item.OrderId,
        TicketTypeId = item.TicketTypeId,
        SequenceNo = sequenceNo,
        UnitPriceMinor = item.UnitPriceMinor,
        Status = IssuedTicketStatus.Valid,
        AdmissionToken = Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(TokenBytes)),
        IssuedAt = issuedAt,
    };
}
