using System.Net;
using TicketService.Orders;
using Xunit;

namespace TicketService.Tests;

public sealed class CheckoutTests(TestDatabase database) : DatabaseTest(database)
{
    [Fact]
    public async Task An_order_is_visible_only_with_its_own_token()
    {
        var order = await App.CreateOrderAsync("GOLD", 1);
        var other = await App.CreateOrderAsync("GOLD", 1);

        var own = await App.GetOrderAsync(order.OrderId, order.CheckoutToken);
        var foreign = await App.GetOrderAsync(order.OrderId, other.CheckoutToken);
        var missing = await App.GetOrderAsync(order.OrderId, null);
        var unknown = await App.GetOrderAsync(Guid.NewGuid(), order.CheckoutToken);

        Assert.Equal(HttpStatusCode.OK, own.StatusCode);
        Assert.Null((await TestApp.ReadAsync<OrderResponse>(own)).CheckoutToken);
        Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, missing.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
    }

    [Fact]
    public async Task The_token_itself_is_never_stored()
    {
        var order = await App.CreateOrderAsync("GOLD", 1);

        var row = await Database.ScalarAsync<string>("SELECT row_to_json(orders)::text FROM orders");

        Assert.DoesNotContain(order.CheckoutToken!, row, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Viewing_ends_after_24_hours()
    {
        var order = await App.CreateOrderAsync("GOLD", 1);

        App.Time.Advance(TimeSpan.FromHours(23));
        var before = await App.GetOrderAsync(order.OrderId, order.CheckoutToken);
        App.Time.Advance(TimeSpan.FromHours(1));
        var after = await App.GetOrderAsync(order.OrderId, order.CheckoutToken);

        Assert.Equal(HttpStatusCode.OK, before.StatusCode);
        Assert.Equal("CHECKOUT_SESSION_ENDED", await TestApp.ErrorCodeAsync(after));
    }

    [Fact]
    public async Task Starting_payment_registers_the_servers_amount_once()
    {
        var order = await App.CreateOrderAsync("VIP", 2);

        var first = await App.StartPaymentAsync(order);
        var second = await App.StartPaymentAsync(order);

        var paymentId = (await TestApp.ReadAsync<OrderPaymentResponse>(first)).PaymentId;
        Assert.Equal(paymentId, (await TestApp.ReadAsync<OrderPaymentResponse>(second)).PaymentId);
        Assert.Equal(1, App.Payments.RegisterCalls);
        var registration = App.Payments.RegistrationFor(order.OrderId);
        Assert.Equal((100000, "AED", order.ExpiresAt),
            (registration.AmountMinor, registration.Currency, registration.ExpiresAt));
        Assert.Equal(
            Convert.ToHexStringLower(CheckoutTokens.Hash(order.CheckoutToken!)), registration.CheckoutTokenHash);
    }

    [Fact]
    public async Task Simultaneous_payment_starts_return_the_same_payment()
    {
        var order = await App.CreateOrderAsync("GOLD", 1);

        var responses = await Task.WhenAll(Enumerable.Range(0, 10).Select(_ => App.StartPaymentAsync(order)));

        var ids = await Task.WhenAll(responses.Select(TestApp.ReadAsync<OrderPaymentResponse>));
        Assert.Single(ids.Distinct());
    }

    [Fact]
    public async Task When_payments_are_down_the_tickets_stay_held_and_a_retry_works()
    {
        var order = await App.CreateOrderAsync("GOLD", 1);

        App.Payments.IsDown = true;
        var refused = await App.StartPaymentAsync(order);
        App.Payments.IsDown = false;
        var accepted = await App.StartPaymentAsync(order);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, refused.StatusCode);
        Assert.Equal("PAYMENT_UNAVAILABLE", await TestApp.ErrorCodeAsync(refused));
        Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        Assert.Equal((1, 0), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task After_the_deadline_paying_is_refused_before_the_expiry_worker_runs()
    {
        var order = await App.CreateOrderAsync("GOLD", 1);
        App.Time.Advance(TimeSpan.FromMinutes(10));

        var payment = await App.StartPaymentAsync(order);
        var current = await TestApp.ReadAsync<OrderResponse>(
            await App.GetOrderAsync(order.OrderId, order.CheckoutToken));

        Assert.Equal("ORDER_EXPIRED", await TestApp.ErrorCodeAsync(payment));
        Assert.Equal(0, App.Payments.RegisterCalls);
        Assert.Equal(("PENDING_PAYMENT", false), (current.Status, current.CanPay));
        Assert.Equal((1, 0), await Database.StockAsync("GOLD"));
    }

    [Fact] // Key test 20
    public async Task Key_rotation_keeps_old_sessions_until_the_old_key_is_removed()
    {
        var key = Guid.NewGuid();
        var order = await App.CreateOrderAsync("GOLD", 1, key);

        await using var rotated = new TestApp(Database.AppConnectionString, new()
        {
            ["Checkout:CurrentKeyId"] = "k2",
            ["Checkout:Keys:k2"] = TestApp.SecondKey,
        });
        var viewed = await rotated.GetOrderAsync(order.OrderId, order.CheckoutToken);
        var replay = await rotated.CreateOrderAsync("GOLD", 1, key);
        var newOrder = await rotated.CreateOrderAsync("GOLD", 1);

        // Configuration in tests can only add keys, so the order is pointed at a key that does not exist.
        await Database.ExecuteAsOwnerAsync($"UPDATE orders SET token_key_id = 'removed' WHERE id = '{order.OrderId}'");
        var viewedAfterRemoval = await rotated.GetOrderAsync(order.OrderId, order.CheckoutToken);
        var replayAfterRemoval = await rotated.OrderAsync("GOLD", 1, key);

        Assert.Equal(HttpStatusCode.OK, viewed.StatusCode);
        Assert.Equal(order.CheckoutToken, replay.CheckoutToken);
        Assert.Equal("k2", await Database.ScalarAsync<string>(
            $"SELECT token_key_id FROM orders WHERE id = '{newOrder.OrderId}'"));
        Assert.Equal(HttpStatusCode.NotFound, viewedAfterRemoval.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, replayAfterRemoval.StatusCode);
        Assert.Equal("CHECKOUT_SESSION_ENDED", await TestApp.ErrorCodeAsync(replayAfterRemoval));
    }

    [Fact]
    public async Task A_payment_started_in_time_is_still_returned_after_the_deadline()
    {
        var order = await App.CreateOrderAsync("GOLD", 1);
        var before = await TestApp.ReadAsync<OrderPaymentResponse>(await App.StartPaymentAsync(order));
        App.Time.Advance(TimeSpan.FromMinutes(10));

        var after = await App.StartPaymentAsync(order);

        Assert.Equal(HttpStatusCode.OK, after.StatusCode);
        Assert.Equal(before, await TestApp.ReadAsync<OrderPaymentResponse>(after));
    }

    [Fact]
    public async Task A_replay_never_returns_a_token_that_does_not_work()
    {
        var key = Guid.NewGuid();
        await App.CreateOrderAsync("GOLD", 1, key);

        // The secret was replaced under the same key ID instead of adding a new key.
        await using var changed = new TestApp(
            Database.AppConnectionString, new() { ["Checkout:Keys:k1"] = TestApp.SecondKey });
        var replay = await changed.OrderAsync("GOLD", 1, key);

        Assert.Equal("CHECKOUT_SESSION_ENDED", await TestApp.ErrorCodeAsync(replay));
    }
}
