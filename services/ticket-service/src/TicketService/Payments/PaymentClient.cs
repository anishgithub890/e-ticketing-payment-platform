using System.Net;
using System.Text.Json;
using TicketService.Common;

namespace TicketService.Payments;

public sealed class PaymentServiceOptions
{
    public const string Section = "PaymentService";

    public Uri? BaseUrl { get; init; }

    public string ClientId { get; init; } = "";

    public string ClientSecret { get; init; } = "";

    public bool IsComplete() => BaseUrl is not null && ClientId.Length > 0 && ClientSecret.Length > 0;
}

/// <summary>Fields the Payment Service fixes for good when a payment is registered.</summary>
public sealed record PaymentRegistration(
    long AmountMinor, string Currency, DateTimeOffset ExpiresAt, string CheckoutTokenHash);

public sealed record RegisteredPayment(Guid PaymentId, string Status);

public interface IPaymentClient
{
    /// <summary>Registers the payment for an order. Repeating it with the same values returns the same payment.</summary>
    Task<Guid> RegisterAsync(Guid orderId, PaymentRegistration registration, CancellationToken cancellationToken);

    /// <summary>True when the payment is cancelled, false when it is already processing or successful.</summary>
    Task<bool> TryCancelAsync(Guid paymentId, CancellationToken cancellationToken);
}

/// <summary>The Payment Service did not answer usefully. The outcome is unknown, so callers must change nothing.</summary>
public sealed class PaymentServiceUnavailableException(string message, Exception? inner = null)
    : Exception(message, inner);

public sealed class PaymentClient(HttpClient http, IHttpContextAccessor contextAccessor) : IPaymentClient
{
    private const string CancelledStatus = "CANCELLED";

    public async Task<Guid> RegisterAsync(
        Guid orderId, PaymentRegistration registration, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Put, $"internal/payments/by-order/{orderId}")
        {
            Content = JsonContent.Create(registration),
        };
        using var response = await SendAsync(request, cancellationToken);
        var payment = await ReadPaymentAsync(response, cancellationToken);
        return payment.PaymentId;
    }

    public async Task<bool> TryCancelAsync(Guid paymentId, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"internal/payments/{paymentId}/cancel");
        using var response = await SendAsync(request, cancellationToken);
        if (response.StatusCode == HttpStatusCode.Conflict)
        {
            return false;
        }

        // Stock is released on this answer, so anything but an explicit CANCELLED is not enough.
        var payment = await ReadPaymentAsync(response, cancellationToken);
        return payment.PaymentId == paymentId && payment.Status == CancelledStatus
            ? true
            : throw new PaymentServiceUnavailableException("The Payment Service did not confirm the cancellation.");
    }

    private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (CorrelationId.Get(contextAccessor.HttpContext) is { } correlationId)
        {
            request.Headers.Add(CorrelationId.Header, correlationId);
        }

        try
        {
            return await http.SendAsync(request, cancellationToken);
        }
        catch (Exception exception) when (
            exception is HttpRequestException
            || (exception is OperationCanceledException && !cancellationToken.IsCancellationRequested))
        {
            throw new PaymentServiceUnavailableException("The Payment Service could not be reached.", exception);
        }
    }

    private static async Task<RegisteredPayment> ReadPaymentAsync(
        HttpResponseMessage response, CancellationToken cancellationToken)
    {
        if (!response.IsSuccessStatusCode)
        {
            throw new PaymentServiceUnavailableException(
                $"The Payment Service answered {(int)response.StatusCode}.");
        }

        try
        {
            var body = await response.Content.ReadFromJsonAsync<ApiResponse<RegisteredPayment>>(cancellationToken);
            return body?.Data is { } payment && payment.PaymentId != Guid.Empty
                ? payment
                : throw new PaymentServiceUnavailableException("The Payment Service sent no payment.");
        }
        catch (JsonException exception)
        {
            throw new PaymentServiceUnavailableException("The Payment Service sent an unreadable answer.", exception);
        }
    }
}
