using System.Net;
using TicketService.Catalog;
using TicketService.Orders;
using Xunit;

namespace TicketService.Tests;

public sealed class OrderCreationTests(TestDatabase database) : DatabaseTest(database)
{
    [Fact]
    public async Task Catalog_has_the_three_ticket_types_from_the_brief()
    {
        var response = await App.Client.GetAsync("/api/ticket-types", TestContext.Current.CancellationToken);

        Assert.Equal(
            [
                new TicketTypeResponse("GOLD", "Gold", 10000, "AED", 200, 200),
                new TicketTypeResponse("PREMIUM", "Premium", 20000, "AED", 200, 200),
                new TicketTypeResponse("VIP", "VIP", 50000, "AED", 200, 200),
            ],
            await TestApp.ReadAsync<List<TicketTypeResponse>>(response));
    }

    [Fact]
    public async Task Two_gold_and_one_vip_cost_700_aed_and_are_held()
    {
        var response = await App.PostOrderAsync(new
        {
            items = new[] { new { code = "VIP", quantity = 1 }, new { code = "GOLD", quantity = 2 } },
        });

        var order = await TestApp.ReadAsync<OrderResponse>(response);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Equal(70000, order.TotalMinor);
        Assert.True(order.CanPay);
        Assert.InRange((order.ExpiresAt - order.ServerTime).TotalSeconds, 598, 601);
        Assert.Equal((2, 0), await Database.StockAsync("GOLD"));
        Assert.Equal((1, 0), await Database.StockAsync("VIP"));
        Assert.True(response.Headers.CacheControl?.NoStore);
    }

    [Theory]
    [InlineData("""{"items":[{"code":"GOLD","quantity":1,"priceMinor":1}]}""")]
    [InlineData("""{"items":[{"code":"GOLD","quantity":1}],"totalMinor":1}""")]
    [InlineData("""{"items":[{"code":"GOLD","quantity":"1"}]}""")]
    [InlineData("""{"items":[{"code":"GOLD","quantity":1.5}]}""")]
    [InlineData("""{"items":[{"code":"GOLD"}]}""")]
    [InlineData("{}")]
    [InlineData("not json")]
    [InlineData("")]
    public async Task A_price_or_malformed_body_is_rejected(string body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/orders")
        {
            Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json"),
        };
        request.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString());

        var response = await App.Client.SendAsync(request, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("INVALID_REQUEST", await TestApp.ErrorCodeAsync(response));
        Assert.Equal(0L, await Database.ScalarAsync<long>("SELECT count(*) FROM orders"));
    }

    [Theory]
    [InlineData("""{"items":[]}""")]
    [InlineData("""{"items":null}""")]
    [InlineData("""{"items":[null]}""")]
    [InlineData("""{"items":[{"code":null,"quantity":1}]}""")]
    [InlineData("""{"items":[{"code":"GOLD","quantity":0}]}""")]
    [InlineData("""{"items":[{"code":"GOLD","quantity":-1}]}""")]
    [InlineData("""{"items":[{"code":"GOLD","quantity":11}]}""")]
    [InlineData("""{"items":[{"code":"SILVER","quantity":1}]}""")]
    [InlineData("""{"items":[{"code":"GOLD\u0000","quantity":1}]}""")]
    [InlineData("""{"items":[{"code":"GOLD","quantity":1},{"code":"GOLD","quantity":1}]}""")]
    public async Task An_invalid_selection_is_rejected(string body)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/orders")
        {
            Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json"),
        };
        request.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString());

        var response = await App.Client.SendAsync(request, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("VALIDATION_FAILED", await TestApp.ErrorCodeAsync(response));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("not-a-uuid")]
    public async Task An_order_needs_an_idempotency_key(string? key)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/orders")
        {
            Content = new StringContent(
                """{"items":[{"code":"GOLD","quantity":1}]}""", System.Text.Encoding.UTF8, "application/json"),
        };
        if (key is not null)
        {
            request.Headers.Add("Idempotency-Key", key);
        }

        var response = await App.Client.SendAsync(request, TestContext.Current.CancellationToken);

        Assert.Equal("IDEMPOTENCY_KEY_REQUIRED", await TestApp.ErrorCodeAsync(response));
    }

    [Fact]
    public async Task When_one_type_is_short_nothing_is_reserved_and_the_key_can_be_reused()
    {
        await Database.ExecuteAsOwnerAsync("UPDATE ticket_inventory SET sold = 199 WHERE ticket_type_id = 3");
        var key = Guid.NewGuid();

        var refused = await App.PostOrderAsync(new
        {
            items = new[] { new { code = "GOLD", quantity = 2 }, new { code = "VIP", quantity = 2 } },
        }, key);
        var accepted = await App.OrderAsync("GOLD", 1, key);

        Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
        Assert.Equal("INSUFFICIENT_STOCK", await TestApp.ErrorCodeAsync(refused));
        Assert.Contains("Only 1 VIP left", await refused.Content.ReadAsStringAsync(TestContext.Current.CancellationToken), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Created, accepted.StatusCode);
        Assert.Equal((1, 0), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task Repeating_a_request_returns_the_same_order_even_with_items_reordered()
    {
        var key = Guid.NewGuid();
        var gold = new { code = "GOLD", quantity = 1 };
        var vip = new { code = "VIP", quantity = 1 };

        var first = await App.PostOrderAsync(new { items = new[] { gold, vip } }, key);
        var second = await App.PostOrderAsync(new { items = new[] { vip, gold } }, key);

        var original = await TestApp.ReadAsync<OrderResponse>(first);
        var replay = await TestApp.ReadAsync<OrderResponse>(second);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        Assert.Equal(original.OrderId, replay.OrderId);
        Assert.Equal(original.CheckoutToken, replay.CheckoutToken);
        Assert.Equal((1, 0), await Database.StockAsync("GOLD"));
    }

    [Fact]
    public async Task Reusing_a_key_for_a_different_order_is_rejected()
    {
        var key = Guid.NewGuid();
        await App.CreateOrderAsync("GOLD", 1, key);

        var response = await App.OrderAsync("GOLD", 2, key);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("IDEMPOTENCY_KEY_REUSED", await TestApp.ErrorCodeAsync(response));
    }

    [Fact] // Key test 1
    public async Task With_250_simultaneous_buyers_exactly_200_get_a_vip_ticket()
    {
        var responses = await Task.WhenAll(Enumerable.Range(0, 250).Select(_ => App.OrderAsync("VIP", 1)));

        Assert.Equal(200, responses.Count(response => response.StatusCode == HttpStatusCode.Created));
        Assert.Equal(50, responses.Count(response => response.StatusCode == HttpStatusCode.Conflict));
        Assert.Equal((200, 0), await Database.StockAsync("VIP"));
    }

    [Fact] // Key test 2
    public async Task Simultaneous_mixed_orders_in_opposite_order_do_not_deadlock()
    {
        var gold = new { code = "GOLD", quantity = 1 };
        var vip = new { code = "VIP", quantity = 1 };

        var responses = await Task.WhenAll(Enumerable.Range(0, 80).Select(index =>
            App.PostOrderAsync(new { items = index % 2 == 0 ? new[] { gold, vip } : [vip, gold] })));

        Assert.All(responses, response => Assert.Equal(HttpStatusCode.Created, response.StatusCode));
        Assert.Equal((80, 0), await Database.StockAsync("GOLD"));
        Assert.Equal((80, 0), await Database.StockAsync("VIP"));
    }

    [Fact] // Key test 12
    public async Task Simultaneous_retries_for_the_last_ticket_all_get_the_same_order()
    {
        for (var round = 0; round < 10; round++)
        {
            await Database.ResetAsync();
            await Database.ExecuteAsOwnerAsync("UPDATE ticket_inventory SET sold = 199 WHERE ticket_type_id = 3");
            var key = Guid.NewGuid();

            var responses = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => App.OrderAsync("VIP", 1, key)));

            Assert.All(responses, response => Assert.True(response.IsSuccessStatusCode));
            var orders = await Task.WhenAll(responses.Select(TestApp.ReadAsync<OrderResponse>));
            Assert.Single(orders.Select(order => order.OrderId).Distinct());
            Assert.Equal((1, 199), await Database.StockAsync("VIP"));
        }
    }
}
