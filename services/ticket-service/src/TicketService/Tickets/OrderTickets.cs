using Microsoft.EntityFrameworkCore;
using TicketService.Common;
using TicketService.Data;
using TicketService.Orders;

namespace TicketService.Tickets;

/// <summary>AdmissionCode is the text inside the QR code. It says nothing about the order or the payment.</summary>
public sealed record IssuedTicketResponse(
    string TicketNo,
    int SequenceNo,
    string Code,
    string Name,
    long UnitPriceMinor,
    string Status,
    DateTimeOffset IssuedAt,
    string AdmissionCode);

/// <summary>TransactionNo is null for orders paid before this service stored it.</summary>
public sealed record OrderTicketsResponse(
    Guid OrderId, string? TransactionNo, string Currency, IReadOnlyList<IssuedTicketResponse> Tickets);

/// <summary>Shows a customer the tickets of their own order.</summary>
public sealed class OrderTickets(TicketDbContext database, OrderCheckout checkout)
{
    // Not a web link and not a UPI or QRIS code, so neither a browser nor a banking app acts on it.
    private const string AdmissionPrefix = "ETICKET-ADMIT:1:";

    /// <summary>The list is empty for a moment if a paid order still waits for its tickets.</summary>
    public async Task<OrderTicketsResponse> GetAsync(Guid orderId, string token, CancellationToken cancellationToken)
    {
        var order = await checkout.GetAsync(orderId, token, cancellationToken);
        if (order.Status != OrderStatus.Paid)
        {
            throw ApiException.Conflict("ORDER_NOT_PAID", "Tickets are issued after payment.");
        }

        var transactionNo = await database.PaymentEvents
            .Where(accepted => accepted.OrderId == orderId)
            .Select(accepted => accepted.TransactionNo)
            .SingleOrDefaultAsync(cancellationToken);
        var tickets = await database.IssuedTickets
            .Where(ticket => ticket.OrderId == orderId)
            .OrderBy(ticket => ticket.SequenceNo)
            .Select(ticket => new IssuedTicketResponse(
                ticket.TicketNo,
                ticket.SequenceNo,
                ticket.TicketType!.Code,
                ticket.TicketType.Name,
                ticket.UnitPriceMinor,
                ticket.Status,
                ticket.IssuedAt,
                AdmissionPrefix + ticket.AdmissionToken))
            .ToListAsync(cancellationToken);
        return new OrderTicketsResponse(orderId, transactionNo, order.Currency, tickets);
    }
}
