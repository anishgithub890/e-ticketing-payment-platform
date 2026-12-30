using System.Net;
using TicketService.Orders;
using Xunit;

namespace TicketService.Tests;

public sealed class PaymentEventTests(TestDatabase database) : DatabaseTest(database)
{
    private async Task<(OrderResponse Order, Guid PaymentId)> OrderWithPaymentAsync(int quantity = 1)
    {
        var order = await App.CreateOrderAsync("GOLD", quantity);
        var payment = await TestApp.ReadAsync<OrderPaymentResponse>(await App.StartPaymentAsync(order));
        return (order, payment.PaymentId);
    }

    [Fact]
    public async Task A_successful_payment_marks_the_order_paid_and_the_stock_sold()
    {
        var (order, paymentId) = await OrderWithPaymentAsync(2);

        var response = await App.SendEventAsync(TestApp.EventFor(order, paymentId));

        var current = await TestApp.ReadAsync<OrderResponse>(
            await App.GetOrderAsync(order.OrderId, order.CheckoutToken));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(("PAID", false, paymentId), (current.Status, current.CanPay, current.PaymentId));
        Assert.Equal((0, 2), await Database.StockAsync("GOLD"));
        var paymentAgain = await TestApp.ReadAsync<OrderPaymentResponse>(await App.StartPaymentAsync(order));
        Assert.Equal(paymentId, paymentAgain.PaymentId);
    }

    [Fact] // Key test 11
    public async Task Twenty_simultaneous_copies_of_an_event_move_stock_once()
    {
        var (order, paymentId) = await OrderWithPaymentAsync(2);
        await App.CreateOrderAsync("GOLD", 5);
        var paymentEvent = TestApp.EventFor(order, paymentId);

        var responses = await Task.WhenAll(Enumerable.Range(0, 20).Select(_ => App.SendEventAsync(paymentEvent)));

        Assert.All(responses, response => Assert.Equal(HttpStatusCode.OK, response.StatusCode));
        Assert.Equal((5, 2), await Database.StockAsync("GOLD"));
    }

    [Fact] // Key test 13, Ticket Service half
    public async Task A_different_amount_is_a_conflict_before_and_after_payment()
    {
        var (order, paymentId) = await OrderWithPaymentAsync();
        var paymentEvent = TestApp.EventFor(order, paymentId);
        var wrongAmount = paymentEvent with { Data = paymentEvent.Data with { AmountMinor = 99900 } };

        var before = await App.SendEventAsync(wrongAmount);
        await App.SendEventAsync(paymentEvent);
        var after = await App.SendEventAsync(wrongAmount);

        Assert.Equal("EVENT_CONFLICT", await TestApp.ErrorCodeAsync(before));
        Assert.Equal("EVENT_CONFLICT", await TestApp.ErrorCodeAsync(after));
        Assert.Equal((0, 1), await Database.StockAsync("GOLD"));
    }

    [Fact] // Key test 19
    public async Task An_event_is_accepted_when_the_payment_id_was_never_stored()
    {
        var order = await App.CreateOrderAsync("GOLD", 1);
        var paymentId = Guid.NewGuid();

        var response = await App.SendEventAsync(TestApp.EventFor(order, paymentId));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(paymentId, await Database.ScalarAsync<Guid>("SELECT payment_id FROM orders WHERE status = 'PAID'"));
    }

    [Fact] // Key test 19
    public async Task An_event_with_a_different_payment_id_is_a_conflict()
    {
        var (order, _) = await OrderWithPaymentAsync();

        var response = await App.SendEventAsync(TestApp.EventFor(order, Guid.NewGuid()));

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal((1, 0), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task One_payment_cannot_pay_for_two_orders()
    {
        var (first, paymentId) = await OrderWithPaymentAsync();
        var second = await App.CreateOrderAsync("GOLD", 1);
        await App.SendEventAsync(TestApp.EventFor(first, paymentId));

        var response = await App.SendEventAsync(TestApp.EventFor(second, paymentId));

        Assert.Equal("EVENT_CONFLICT", await TestApp.ErrorCodeAsync(response));
        Assert.Equal((1, 1), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task Unknown_orders_and_event_types_are_refused()
    {
        var (order, paymentId) = await OrderWithPaymentAsync();
        var paymentEvent = TestApp.EventFor(order, paymentId);

        var unknownOrder = await App.SendEventAsync(
            paymentEvent with { Data = paymentEvent.Data with { OrderId = Guid.NewGuid() } });
        var unknownType = await App.SendEventAsync(paymentEvent with { Type = "payment.failed" });

        Assert.Equal(HttpStatusCode.NotFound, unknownOrder.StatusCode);
        Assert.Equal("UNSUPPORTED_EVENT", await TestApp.ErrorCodeAsync(unknownType));
    }

    [Theory]
    [InlineData("payment-service", "wrong")]
    [InlineData("payment-service", null)]
    [InlineData("someone-else", TestApp.PaymentClientSecret)]
    public async Task Events_need_the_payment_services_credentials(string clientId, string? secret)
    {
        var (order, paymentId) = await OrderWithPaymentAsync();

        var response = await App.SendEventAsync(TestApp.EventFor(order, paymentId), secret, clientId);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal((1, 0), await Database.StockAsync("GOLD"));
    }
}
