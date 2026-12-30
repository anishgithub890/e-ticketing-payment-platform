using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using TicketService.Payments;
using Xunit;

namespace TicketService.Tests;

/// <summary>Fixes the HTTP contract that the Payment Service must implement in Phase 3.</summary>
public sealed class PaymentClientTests
{
    private static readonly Guid OrderId = Guid.NewGuid();
    private static readonly Guid PaymentId = Guid.NewGuid();
    private static readonly PaymentRegistration Registration =
        new(70000, "AED", new DateTimeOffset(2026, 12, 30, 12, 0, 0, TimeSpan.Zero), "abc123");

    private sealed class StubHandler(Func<HttpRequestMessage, Task<HttpResponseMessage>> answer) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken) => answer(request);
    }

    private static PaymentClient ClientThatGets(Func<HttpRequestMessage, Task<HttpResponseMessage>> answer) =>
        new(new HttpClient(new StubHandler(answer)) { BaseAddress = new Uri("http://payment/") }, new HttpContextAccessor());

    private static PaymentClient ClientThatGets(HttpStatusCode status, string body) =>
        ClientThatGets(_ => Task.FromResult(new HttpResponseMessage(status)
        {
            Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json"),
        }));

    private static string Payment(string status) => JsonSerializer.Serialize(new
    {
        success = true,
        data = new { paymentId = PaymentId, status, method = (string?)null },
        error = (object?)null,
        meta = (object?)null,
    });

    [Fact]
    public async Task Registration_sends_the_agreed_request()
    {
        string? sent = null;
        var client = ClientThatGets(async request =>
        {
            sent = $"{request.Method} {request.RequestUri!.AbsolutePath} {await request.Content!.ReadAsStringAsync()}";
            return new HttpResponseMessage(HttpStatusCode.Created) { Content = new StringContent(Payment("CREATED")) };
        });

        var id = await client.RegisterAsync(OrderId, Registration, TestContext.Current.CancellationToken);

        Assert.Equal(PaymentId, id);
        Assert.Equal(
            $"PUT /internal/payments/by-order/{OrderId} "
            + """{"amountMinor":70000,"currency":"AED","expiresAt":"2026-12-30T12:00:00+00:00","checkoutTokenHash":"abc123"}""",
            sent);
    }

    [Fact]
    public async Task Cancel_is_true_only_when_the_payment_is_cancelled()
    {
        var token = TestContext.Current.CancellationToken;

        Assert.True(await ClientThatGets(HttpStatusCode.OK, Payment("CANCELLED")).TryCancelAsync(PaymentId, token));
        Assert.False(await ClientThatGets(HttpStatusCode.Conflict, "{}").TryCancelAsync(PaymentId, token));
    }

    [Theory]
    [InlineData(HttpStatusCode.OK, "SUCCEEDED")]
    [InlineData(HttpStatusCode.OK, null)]
    [InlineData(HttpStatusCode.NotFound, null)]
    [InlineData(HttpStatusCode.InternalServerError, null)]
    public async Task Any_other_answer_to_cancel_means_unknown(HttpStatusCode status, string? paymentStatus)
    {
        var body = paymentStatus is null ? "<html>" : Payment(paymentStatus);

        await Assert.ThrowsAsync<PaymentServiceUnavailableException>(() =>
            ClientThatGets(status, body).TryCancelAsync(PaymentId, TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task Timeouts_and_lost_connections_mean_unknown()
    {
        var timeout = ClientThatGets(_ => throw new TaskCanceledException());
        var refused = ClientThatGets(_ => throw new HttpRequestException());

        await Assert.ThrowsAsync<PaymentServiceUnavailableException>(() =>
            timeout.RegisterAsync(OrderId, Registration, TestContext.Current.CancellationToken));
        await Assert.ThrowsAsync<PaymentServiceUnavailableException>(() =>
            refused.RegisterAsync(OrderId, Registration, TestContext.Current.CancellationToken));
    }
}
