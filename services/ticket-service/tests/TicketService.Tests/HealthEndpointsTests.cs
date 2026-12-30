using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace TicketService.Tests;

public sealed class HealthEndpointsTests
{
    // Port 1 refuses connections, so this stands in for a database that is down.
    private const string UnreachableDatabase = "Host=127.0.0.1;Port=1;Database=x;Username=x;Password=x;Timeout=2";

    private static WebApplicationFactory<Program> CreateApp(string connectionString) =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(host =>
            host.UseSetting("ConnectionStrings:TicketDb", connectionString));

    [Fact]
    public async Task Live_returns_ok_even_when_the_database_is_down()
    {
        await using var app = CreateApp(UnreachableDatabase);

        var response = await app.CreateClient().GetAsync("/health/live", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Ready_returns_503_without_leaking_details_when_the_database_is_down()
    {
        await using var app = CreateApp(UnreachableDatabase);

        var response = await app.CreateClient().GetAsync("/health/ready", TestContext.Current.CancellationToken);
        var body = await response.Content.ReadFromJsonAsync<ApiResponse<HealthStatus>>(TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal(new ApiError("NOT_READY", "The database is not reachable."), body?.Error);
        Assert.False(body?.Success);
    }

    [Fact]
    public async Task Startup_fails_when_the_connection_string_is_missing()
    {
        await using var app = CreateApp("");

        var exception = Assert.Throws<InvalidOperationException>(() => app.CreateClient());

        Assert.Contains("ConnectionStrings:TicketDb", exception.Message, StringComparison.Ordinal);
    }
}
