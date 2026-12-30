using System.Net;
using Xunit;

namespace TicketService.Tests;

public sealed class HealthEndpointsTests(TestDatabase database)
{
    // Port 1 refuses connections, so this stands in for a database that is down.
    private const string UnreachableDatabase = "Host=127.0.0.1;Port=1;Database=x;Username=x;Password=x;Timeout=2";

    [Fact]
    public async Task Live_returns_ok_even_when_the_database_is_down()
    {
        await using var app = new TestApp(UnreachableDatabase);

        var response = await app.Client.GetAsync("/health/live", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Ready_returns_ok_when_the_database_answers()
    {
        await using var app = new TestApp(database.AppConnectionString);

        var response = await app.Client.GetAsync("/health/ready", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Ready_returns_503_without_leaking_details_when_the_database_is_down()
    {
        await using var app = new TestApp(UnreachableDatabase);

        var response = await app.Client.GetAsync("/health/ready", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("NOT_READY", await TestApp.ErrorCodeAsync(response));
        Assert.DoesNotContain("127.0.0.1", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken), StringComparison.Ordinal);
    }

    [Fact]
    public async Task An_unreachable_database_gives_503_instead_of_500()
    {
        await using var app = new TestApp(UnreachableDatabase);

        var response = await app.Client.GetAsync("/api/ticket-types", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("SERVICE_BUSY", await TestApp.ErrorCodeAsync(response));
    }

    [Theory]
    [InlineData("ConnectionStrings:TicketDb", "")]
    [InlineData("Checkout:CurrentKeyId", "unknown")]
    [InlineData("Checkout:Keys:k1", "too-short")]
    [InlineData("PaymentService:ClientSecret", "")]
    [InlineData("ServiceClients:payment-service", "not-a-hash")]
    [InlineData("LedgerService:ClientSecret", "")]
    [InlineData("Backoffice:AdminPassword", "too-short")]
    [InlineData("RateLimits:OrdersPerMinute", "0")]
    public void Startup_fails_when_a_setting_is_missing_or_unsafe(string setting, string value)
    {
        var exception = Record.Exception(() =>
            new TestApp(database.AppConnectionString, new Dictionary<string, string> { [setting] = value }));

        Assert.NotNull(exception);
        Assert.Contains(setting.Split(':')[0], exception.ToString(), StringComparison.Ordinal);
    }
}
