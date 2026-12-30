using System.Net;
using TicketService.Orders;
using TicketService.Tickets;
using Xunit;

namespace TicketService.Tests;

public sealed class IssuedTicketTests(TestDatabase database) : DatabaseTest(database)
{
    private static readonly (string, int)[] TwoGoldOneVip = [("VIP", 1), ("GOLD", 2)];

    private async Task<OrderResponse> OrderAsync(params (string Code, int Quantity)[] items)
    {
        var response = await App.PostOrderAsync(
            new { items = items.Select(item => new { code = item.Code, quantity = item.Quantity }) });
        response.EnsureSuccessStatusCode();
        return await TestApp.ReadAsync<OrderResponse>(response);
    }

    private async Task<PaymentEvent> EventForAsync(OrderResponse order, string method = "CARD")
    {
        var payment = await TestApp.ReadAsync<OrderPaymentResponse>(await App.StartPaymentAsync(order));
        var paymentEvent = TestApp.EventFor(order, payment.PaymentId);
        return paymentEvent with { Data = paymentEvent.Data with { Method = method } };
    }

    private async Task<OrderTicketsResponse> TicketsAsync(OrderResponse order)
    {
        var response = await App.GetTicketsAsync(order.OrderId, order.CheckoutToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return await TestApp.ReadAsync<OrderTicketsResponse>(response);
    }

    private Task<long> CountAsync() => Database.ScalarAsync<long>("SELECT count(*) FROM issued_tickets");

    [Theory]
    [InlineData("CARD")]
    [InlineData("QR")]
    public async Task Each_purchased_unit_becomes_one_ticket_with_the_facts_of_the_order(string method)
    {
        var order = await OrderAsync(TwoGoldOneVip);
        var paymentEvent = await EventForAsync(order, method);
        var before = DateTimeOffset.UtcNow.AddSeconds(-1);

        await App.SendEventAsync(paymentEvent);
        var result = await TicketsAsync(order);

        Assert.Equal((order.OrderId, paymentEvent.Data.TransactionNo, "AED"),
            (result.OrderId, result.TransactionNo, result.Currency));
        Assert.Equal(
            [(1, "GOLD", "Gold", 10000L), (2, "GOLD", "Gold", 10000L), (3, "VIP", "VIP", 50000L)],
            result.Tickets.Select(ticket => (ticket.SequenceNo, ticket.Code, ticket.Name, ticket.UnitPriceMinor)));
        Assert.Equal(order.TotalMinor, result.Tickets.Sum(ticket => ticket.UnitPriceMinor));
        Assert.All(result.Tickets, ticket =>
        {
            Assert.Equal("VALID", ticket.Status);
            Assert.InRange(ticket.IssuedAt, before, DateTimeOffset.UtcNow.AddSeconds(1));
        });
    }

    [Fact]
    public async Task A_single_ticket_order_gets_one_ticket()
    {
        var order = await OrderAsync(("PREMIUM", 1));
        await App.SendEventAsync(await EventForAsync(order));

        Assert.Equal("PREMIUM", Assert.Single((await TicketsAsync(order)).Tickets).Code);
    }

    [Fact]
    public async Task Numbers_and_codes_are_unique_random_and_reveal_nothing()
    {
        var first = await OrderAsync(("GOLD", 10));
        var second = await OrderAsync(("GOLD", 10));
        var events = new[] { await EventForAsync(first), await EventForAsync(second) };
        foreach (var paymentEvent in events)
        {
            await App.SendEventAsync(paymentEvent);
        }

        var tickets = (await TicketsAsync(first)).Tickets.Concat((await TicketsAsync(second)).Tickets).ToList();

        Assert.Equal(20, tickets.Select(ticket => ticket.TicketNo).Distinct().Count());
        Assert.Equal(20, tickets.Select(ticket => ticket.AdmissionCode).Distinct().Count());
        Assert.All(tickets, ticket =>
        {
            Assert.Matches("^TKT-[0-9A-HJKMNP-TV-Z]{12}$", ticket.TicketNo);
            // 43 characters of Base64Url are 256 random bits, and there is nothing else in the code.
            Assert.Matches("^ETICKET-ADMIT:1:[A-Za-z0-9_-]{43}$", ticket.AdmissionCode);
            Assert.DoesNotContain(ticket.TicketNo, ticket.AdmissionCode, StringComparison.Ordinal);
        });
    }

    [Fact]
    public async Task Repeated_and_simultaneous_events_issue_tickets_once()
    {
        var order = await OrderAsync(TwoGoldOneVip);
        var paymentEvent = await EventForAsync(order);

        var responses = await Task.WhenAll(Enumerable.Range(0, 20).Select(_ => App.SendEventAsync(paymentEvent)));
        var tickets = await TicketsAsync(order);
        await App.SendEventAsync(paymentEvent);

        Assert.All(responses, response => Assert.Equal(HttpStatusCode.OK, response.StatusCode));
        Assert.Equal(3, await CountAsync());
        Assert.Equal(tickets.Tickets, (await TicketsAsync(order)).Tickets);
        Assert.Equal((0, 2), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task Tickets_stay_the_same_after_a_restart()
    {
        var order = await OrderAsync(TwoGoldOneVip);
        await App.SendEventAsync(await EventForAsync(order));
        var before = await TicketsAsync(order);

        await using var restarted = new TestApp(Database.AppConnectionString);
        var after = await TestApp.ReadAsync<OrderTicketsResponse>(
            await restarted.GetTicketsAsync(order.OrderId, order.CheckoutToken));

        Assert.Equal(before.Tickets, after.Tickets);
    }

    [Fact]
    public async Task If_tickets_cannot_be_issued_the_order_is_not_paid_and_the_repeated_event_completes_it()
    {
        var order = await OrderAsync(("GOLD", 2));
        var paymentEvent = await EventForAsync(order);
        await Database.ExecuteAsOwnerAsync("REVOKE INSERT ON issued_tickets FROM ticket_app");
        HttpResponseMessage failed;
        try
        {
            failed = await App.SendEventAsync(paymentEvent);
        }
        finally
        {
            await Database.ExecuteAsOwnerAsync("GRANT INSERT ON issued_tickets TO ticket_app");
        }

        var stockAfterFailure = await Database.StockAsync("GOLD");
        var repeated = await App.SendEventAsync(paymentEvent);

        Assert.Equal(HttpStatusCode.InternalServerError, failed.StatusCode);
        Assert.Equal((2, 0), stockAfterFailure);
        Assert.Equal(HttpStatusCode.OK, repeated.StatusCode);
        Assert.Equal(2, (await TicketsAsync(order)).Tickets.Count);
    }

    [Fact]
    public async Task Unpaid_and_expired_orders_have_no_tickets()
    {
        var order = await OrderAsync(("GOLD", 1));

        var unpaid = await App.GetTicketsAsync(order.OrderId, order.CheckoutToken);
        App.Time.Advance(TimeSpan.FromMinutes(11));
        await App.RunExpiryAsync();
        var expired = await App.GetTicketsAsync(order.OrderId, order.CheckoutToken);

        Assert.Equal(0, await App.IssueMissingTicketsAsync());
        Assert.Equal((HttpStatusCode.Conflict, HttpStatusCode.Conflict), (unpaid.StatusCode, expired.StatusCode));
        Assert.Equal("ORDER_NOT_PAID", await TestApp.ErrorCodeAsync(unpaid));
        Assert.Equal("ORDER_NOT_PAID", await TestApp.ErrorCodeAsync(expired));
        Assert.Equal(0, await CountAsync());
    }

    [Fact]
    public async Task Only_the_orders_own_token_opens_its_tickets()
    {
        var mine = await OrderAsync(("GOLD", 1));
        var other = await OrderAsync(("GOLD", 1));
        await App.SendEventAsync(await EventForAsync(mine));
        await App.SendEventAsync(await EventForAsync(other));

        var withOtherToken = await App.GetTicketsAsync(mine.OrderId, other.CheckoutToken);
        var withoutToken = await App.GetTicketsAsync(mine.OrderId, null);
        var allowed = await App.GetTicketsAsync(mine.OrderId, mine.CheckoutToken);
        App.Time.Advance(TimeSpan.FromHours(25));
        var tooLate = await App.GetTicketsAsync(mine.OrderId, mine.CheckoutToken);

        Assert.Equal("ORDER_NOT_FOUND", await TestApp.ErrorCodeAsync(withOtherToken));
        Assert.Equal("CHECKOUT_TOKEN_REQUIRED", await TestApp.ErrorCodeAsync(withoutToken));
        Assert.Equal("CHECKOUT_SESSION_ENDED", await TestApp.ErrorCodeAsync(tooLate));
        Assert.True(allowed.Headers.CacheControl?.NoStore);
    }

    [Fact]
    public async Task An_order_paid_before_tickets_existed_gets_them_once()
    {
        var order = await OrderAsync(TwoGoldOneVip);
        await PayWithOldVersionAsync(order);

        var waiting = await TicketsAsync(order);
        // Two copies of the service look at the same time.
        await Task.WhenAll(App.IssueMissingTicketsAsync(), App.IssueMissingTicketsAsync());
        var again = await App.IssueMissingTicketsAsync();
        var issued = await TicketsAsync(order);

        Assert.Empty(waiting.Tickets);
        Assert.Equal(0, again);
        Assert.Null(issued.TransactionNo);
        Assert.Equal(["GOLD", "GOLD", "VIP"], issued.Tickets.Select(ticket => ticket.Code));
        Assert.Equal(3, await CountAsync());
    }

    private Task PayWithOldVersionAsync(OrderResponse order) => Database.ExecuteAsAppAsync(
        $"UPDATE orders SET status = 'PAID', payment_id = '{Guid.NewGuid()}', paid_at = now() WHERE id = '{order.OrderId}'");
}
