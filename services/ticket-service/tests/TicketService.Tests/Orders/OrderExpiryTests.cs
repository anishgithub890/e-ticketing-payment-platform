using System.Net;
using TicketService.Orders;
using Xunit;

namespace TicketService.Tests;

public sealed class OrderExpiryTests(TestDatabase database) : DatabaseTest(database)
{
    private static readonly TimeSpan PastDeadline = TimeSpan.FromMinutes(11);

    [Fact]
    public async Task Orders_before_their_deadline_are_left_alone()
    {
        await App.CreateOrderAsync("GOLD", 1);
        App.Time.Advance(TimeSpan.FromMinutes(9));

        Assert.Equal(0, await App.RunExpiryAsync());
        Assert.Equal((1, 0), await Database.StockAsync("GOLD"));
    }

    [Fact] // Key test 18, Ticket Service half
    public async Task An_order_whose_payment_was_never_registered_expires_and_leaves_a_cancelled_payment()
    {
        var order = await App.CreateOrderAsync("GOLD", 3);
        App.Time.Advance(PastDeadline);

        var expired = await App.RunExpiryAsync();
        var again = await App.RunExpiryAsync();

        Assert.Equal((1, 0), (expired, again));
        Assert.Equal("CANCELLED", App.Payments.StatusFor(order.OrderId));
        Assert.Equal((0, 0), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task A_payment_that_already_succeeded_keeps_the_stock_and_can_still_complete()
    {
        var order = await App.CreateOrderAsync("GOLD", 1);
        await App.StartPaymentAsync(order);
        App.Payments.MarkSucceeded(order.OrderId);
        App.Time.Advance(PastDeadline);

        var expired = await App.RunExpiryAsync();
        var stockAfterExpiry = await Database.StockAsync("GOLD");
        var response = await App.SendEventAsync(
            TestApp.EventFor(order, App.Payments.PaymentFor(order.OrderId)!.Value));

        Assert.Equal(0, expired);
        Assert.Equal((1, 0), stockAfterExpiry);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal((0, 1), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task When_the_payment_state_is_unknown_stock_is_kept_until_it_is_known()
    {
        await App.CreateOrderAsync("GOLD", 1);
        App.Time.Advance(PastDeadline);

        App.Payments.IsDown = true;
        Assert.Equal(0, await App.RunExpiryAsync());
        Assert.Equal((1, 0), await Database.StockAsync("GOLD"));

        App.Payments.IsDown = false;
        Assert.Equal(1, await App.RunExpiryAsync());
        Assert.Equal((0, 0), await Database.StockAsync("GOLD"));
    }

    [Fact] // Key test 11
    public async Task Simultaneous_expiry_runs_release_stock_once()
    {
        await App.CreateOrderAsync("GOLD", 2);
        App.Time.Advance(PastDeadline);
        // A fresh order holds stock that a double release would wrongly take.
        await App.CreateOrderAsync("GOLD", 5);

        // Every run waits until all of them have the cancellation, so all try to release at once.
        const int Runs = 8;
        var arrived = 0;
        var everyoneArrived = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        App.Payments.AfterCancel = () =>
        {
            if (Interlocked.Increment(ref arrived) == Runs)
            {
                everyoneArrived.SetResult();
            }

            return everyoneArrived.Task.WaitAsync(TimeSpan.FromSeconds(10));
        };

        var results = await Task.WhenAll(Enumerable.Range(0, Runs).Select(_ => App.RunExpiryAsync()));

        Assert.Equal(1, results.Sum());
        Assert.Equal((5, 0), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task A_payment_event_for_an_expired_order_is_refused()
    {
        var order = await App.CreateOrderAsync("GOLD", 1);
        App.Time.Advance(PastDeadline);
        await App.RunExpiryAsync();

        var response = await App.SendEventAsync(TestApp.EventFor(order, Guid.NewGuid()));

        Assert.Equal("ORDER_STATE_CONFLICT", await TestApp.ErrorCodeAsync(response));
        Assert.Equal((0, 0), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task Retrying_the_order_request_after_expiry_shows_that_it_expired()
    {
        var key = Guid.NewGuid();
        await App.CreateOrderAsync("GOLD", 1, key);
        App.Time.Advance(PastDeadline);
        await App.RunExpiryAsync();

        var replay = await App.CreateOrderAsync("GOLD", 1, key);

        Assert.Equal(("EXPIRED", false), (replay.Status, replay.CanPay));
    }

    [Fact]
    public async Task An_abandoned_checkout_expires_and_its_payment_is_cancelled()
    {
        var order = await App.CreateOrderAsync("GOLD", 2);
        await App.StartPaymentAsync(order);
        App.Time.Advance(PastDeadline);

        var expired = await App.RunExpiryAsync();

        Assert.Equal(1, expired);
        Assert.Equal("CANCELLED", App.Payments.StatusFor(order.OrderId));
        Assert.Equal((0, 0), await Database.StockAsync("GOLD"));
        Assert.Equal("ORDER_EXPIRED", await TestApp.ErrorCodeAsync(await App.StartPaymentAsync(order)));
    }

    [Fact]
    public async Task One_order_that_fails_unexpectedly_does_not_block_the_others()
    {
        await App.CreateOrderAsync("GOLD", 1);
        await App.CreateOrderAsync("GOLD", 1);
        App.Time.Advance(PastDeadline);
        var calls = 0;
        App.Payments.AfterCancel = () => ++calls == 1
            ? throw new InvalidOperationException("unexpected")
            : Task.CompletedTask;

        Assert.Equal(1, await App.RunExpiryAsync());
        Assert.Equal((1, 0), await Database.StockAsync("GOLD"));
        Assert.Equal(1, await App.RunExpiryAsync());
        Assert.Equal((0, 0), await Database.StockAsync("GOLD"));
    }
}
