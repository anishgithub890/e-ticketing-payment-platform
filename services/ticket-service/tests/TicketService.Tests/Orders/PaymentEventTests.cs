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

    public static TheoryData<string, Func<PaymentEvent, PaymentEvent>> ChangedFacts => new()
    {
        { "event ID", sent => sent with { EventId = Guid.NewGuid() } },
        { "time", sent => sent with { OccurredAt = sent.OccurredAt.AddMilliseconds(1) } },
        { "payment ID", sent => sent with { Data = sent.Data with { PaymentId = Guid.NewGuid() } } },
        { "transaction ID", sent => sent with { Data = sent.Data with { TransactionId = Guid.NewGuid() } } },
        { "transaction reference", sent => sent with { Data = sent.Data with { TransactionNo = "TXN-OTHER" } } },
        { "amount", sent => sent with { Data = sent.Data with { AmountMinor = 1 } } },
        { "currency", sent => sent with { Data = sent.Data with { Currency = "USD" } } },
        { "method", sent => sent with { Data = sent.Data with { Method = "QR" } } },
    };

    [Theory]
    [MemberData(nameof(ChangedFacts), DisableDiscoveryEnumeration = true)]
    public async Task A_repeated_event_with_one_changed_fact_is_a_conflict(
        string fact, Func<PaymentEvent, PaymentEvent> change)
    {
        var (order, paymentId) = await OrderWithPaymentAsync();
        var paymentEvent = TestApp.EventFor(order, paymentId);
        await App.SendEventAsync(paymentEvent);

        var changed = await App.SendEventAsync(change(paymentEvent));
        var identical = await App.SendEventAsync(paymentEvent);

        Assert.True(changed.StatusCode == HttpStatusCode.Conflict, $"A changed {fact} gave {changed.StatusCode}");
        Assert.Equal("EVENT_CONFLICT", await TestApp.ErrorCodeAsync(changed));
        Assert.Equal(HttpStatusCode.OK, identical.StatusCode);
        Assert.Equal((0, 1), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task Time_zone_and_correlation_ID_do_not_make_an_event_different()
    {
        var (order, paymentId) = await OrderWithPaymentAsync();
        var paymentEvent = TestApp.EventFor(order, paymentId);
        await App.SendEventAsync(paymentEvent);

        var response = await App.SendEventAsync(paymentEvent with
        {
            OccurredAt = paymentEvent.OccurredAt.ToOffset(TimeSpan.FromHours(4)),
            CorrelationId = "another",
        });

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Of_simultaneous_conflicting_events_exactly_one_version_is_accepted()
    {
        var (order, paymentId) = await OrderWithPaymentAsync(2);
        var first = TestApp.EventFor(order, paymentId);
        var second = first with { Data = first.Data with { TransactionNo = "TXN-OTHER" } };

        var responses = await Task.WhenAll(
            Enumerable.Range(0, 20).Select(index => App.SendEventAsync(index % 2 == 0 ? first : second)));

        var accepted = responses.Select(response => response.StatusCode == HttpStatusCode.OK).ToList();
        var evenWon = accepted[0];
        Assert.All(accepted.Index(), item => Assert.Equal(item.Index % 2 == 0 == evenWon, item.Item));
        Assert.All(
            responses.Where(response => response.StatusCode != HttpStatusCode.OK),
            response => Assert.Equal(HttpStatusCode.Conflict, response.StatusCode));
        Assert.Equal((0, 2), await Database.StockAsync("GOLD"));
        Assert.Equal(1L, await Database.ScalarAsync<long>("SELECT count(*) FROM payment_events"));
    }

    [Fact]
    public async Task One_transaction_cannot_pay_for_two_orders()
    {
        var (first, firstPayment) = await OrderWithPaymentAsync();
        var (second, secondPayment) = await OrderWithPaymentAsync();
        var paid = TestApp.EventFor(first, firstPayment);
        await App.SendEventAsync(paid);
        var reused = TestApp.EventFor(second, secondPayment);

        var responses = new[]
        {
            await App.SendEventAsync(reused with { EventId = paid.EventId }),
            await App.SendEventAsync(reused with { Data = reused.Data with { TransactionId = paid.Data.TransactionId } }),
            await App.SendEventAsync(reused with { Data = reused.Data with { TransactionNo = paid.Data.TransactionNo } }),
        };

        foreach (var response in responses)
        {
            Assert.Equal("EVENT_CONFLICT", await TestApp.ErrorCodeAsync(response));
        }

        Assert.Equal((1, 1), await Database.StockAsync("GOLD"));
        Assert.Equal(HttpStatusCode.OK, (await App.SendEventAsync(reused)).StatusCode);
    }

    [Fact]
    public async Task An_order_paid_before_events_were_stored_is_compared_with_what_is_known()
    {
        var (order, paymentId) = await OrderWithPaymentAsync();
        var paymentEvent = TestApp.EventFor(order, paymentId);
        await App.SendEventAsync(paymentEvent);
        await Database.ExecuteAsOwnerAsync(
            "ALTER TABLE payment_events DISABLE TRIGGER payment_events_append_only; DELETE FROM payment_events; "
            + "ALTER TABLE payment_events ENABLE TRIGGER payment_events_append_only");

        var identical = await App.SendEventAsync(paymentEvent);
        var changed = await App.SendEventAsync(paymentEvent with { OccurredAt = paymentEvent.OccurredAt.AddSeconds(1) });

        Assert.Equal((HttpStatusCode.OK, HttpStatusCode.Conflict), (identical.StatusCode, changed.StatusCode));
    }

    [Theory]
    [InlineData("TXN 1", "CARD")]
    [InlineData("", "CARD")]
    [InlineData(null, "CARD")]
    [InlineData("TXN-1", "card")]
    [InlineData("TXN-1", null)]
    public async Task Malformed_facts_are_refused(string? transactionNo, string? method)
    {
        var (order, paymentId) = await OrderWithPaymentAsync();
        var paymentEvent = TestApp.EventFor(order, paymentId);

        var response = await App.SendEventAsync(
            paymentEvent with { Data = paymentEvent.Data with { TransactionNo = transactionNo!, Method = method! } });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal((1, 0), await Database.StockAsync("GOLD"));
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
