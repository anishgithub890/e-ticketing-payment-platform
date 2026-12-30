using System.Net;
using System.Net.Http.Json;
using Xunit;

namespace TicketService.Tests.Common;

public sealed class RateLimitTests(TestDatabase database) : DatabaseTest(database)
{
    private static async Task<HttpResponseMessage> SendAsync(TestApp app, string path, string forwardedFor)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(new { }) };
        request.Headers.Add("X-Forwarded-For", forwardedFor);
        return await app.Client.SendAsync(request, TestContext.Current.CancellationToken);
    }

    [Theory]
    [InlineData("/api/orders", "RateLimits:OrdersPerMinute")]
    [InlineData("/api/backoffice/session", "RateLimits:SignInsPerMinute")]
    public async Task One_visitor_is_limited_without_affecting_others(string path, string setting)
    {
        await using var app = new TestApp(Database.AppConnectionString, new() { [setting] = "2" });

        var first = await SendAsync(app, path, "10.0.0.1");
        await SendAsync(app, path, "10.0.0.1");
        var third = await SendAsync(app, path, "10.0.0.1");
        // The first part is what a visitor could send. Only the last one comes from the proxy.
        var disguised = await SendAsync(app, path, "10.9.9.9, 10.0.0.1");
        var other = await SendAsync(app, path, "10.0.0.2");

        Assert.Equal(HttpStatusCode.TooManyRequests, third.StatusCode);
        Assert.Equal("TOO_MANY_REQUESTS", await TestApp.ErrorCodeAsync(third));
        Assert.True(third.Headers.RetryAfter?.Delta > TimeSpan.Zero);
        Assert.Equal(HttpStatusCode.TooManyRequests, disguised.StatusCode);
        Assert.NotEqual(HttpStatusCode.TooManyRequests, first.StatusCode);
        Assert.NotEqual(HttpStatusCode.TooManyRequests, other.StatusCode);
    }
}
