using System.Text.RegularExpressions;
using TicketService.Common;
using TicketService.Data;

namespace TicketService.Orders;

/// <summary>Checks a received event and turns it into the facts that are stored and compared.</summary>
public static partial class PaymentEventRules
{
    private const string PaymentSucceeded = "payment.succeeded";

    public static AcceptedPaymentEvent Read(PaymentEvent paymentEvent)
    {
        if (paymentEvent.Type != PaymentSucceeded || paymentEvent.Data is null)
        {
            throw ApiException.Invalid("UNSUPPORTED_EVENT", "This event type is not supported.");
        }

        var data = paymentEvent.Data;
        // A JSON null gets past the type, so both texts can still be missing here.
        if (!Reference().IsMatch(data.TransactionNo ?? "") || !Method().IsMatch(data.Method ?? ""))
        {
            throw new ApiException(
                StatusCodes.Status400BadRequest, "INVALID_REQUEST", "Check the transaction reference and method.");
        }

        return new AcceptedPaymentEvent
        {
            EventId = paymentEvent.EventId,
            EventType = paymentEvent.Type,
            OrderId = data.OrderId,
            PaymentId = data.PaymentId,
            TransactionId = data.TransactionId,
            TransactionNo = data.TransactionNo!,
            AmountMinor = data.AmountMinor,
            Currency = data.Currency,
            Method = data.Method!,
            OccurredAt = WholeMilliseconds(paymentEvent.OccurredAt),
        };
    }

    /// <summary>All three services store and compare this time in whole milliseconds.</summary>
    public static DateTimeOffset WholeMilliseconds(DateTimeOffset time) =>
        DateTimeOffset.FromUnixTimeMilliseconds(time.ToUnixTimeMilliseconds());

    // The same rules as in the Ledger Service, so that both accept or refuse an event.
    [GeneratedRegex(@"^[A-Za-z0-9-]{1,64}\z")]
    private static partial Regex Reference();

    [GeneratedRegex(@"^[A-Z0-9_]{1,32}\z")]
    private static partial Regex Method();
}
