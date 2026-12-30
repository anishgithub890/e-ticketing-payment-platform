using System.Net;
using Xunit;

namespace TicketService.Tests;

public sealed class ApiContractTests(TestDatabase database) : DatabaseTest(database)
{
    private static readonly string ContractFile = TestDatabase.PathInRepository("contracts/ticket-service.json");

    /// <summary>Run with UPDATE_CONTRACTS=1 to write the file after an intended API change.</summary>
    [Fact]
    public async Task The_published_api_description_is_current()
    {
        var actual = await App.Client.GetStringAsync("/openapi/v1.json", TestContext.Current.CancellationToken);
        if (Environment.GetEnvironmentVariable("UPDATE_CONTRACTS") == "1")
        {
            await File.WriteAllTextAsync(ContractFile, actual, TestContext.Current.CancellationToken);
        }

        Assert.Equal(await File.ReadAllTextAsync(ContractFile, TestContext.Current.CancellationToken), actual);
    }

    [Fact]
    public async Task Unknown_routes_use_the_shared_error_shape()
    {
        var response = await App.Client.GetAsync("/api/unknown", TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("NOT_FOUND", await TestApp.ErrorCodeAsync(response));
    }

    [Theory]
    [InlineData("request-123", true)]
    [InlineData("bad value{}", false)]
    public async Task A_safe_correlation_id_is_kept_and_an_unsafe_one_replaced(string sent, bool isKept)
    {
        var request = new HttpRequestMessage(HttpMethod.Get, "/health/live");
        request.Headers.TryAddWithoutValidation("X-Correlation-Id", sent);

        var response = await App.Client.SendAsync(request, TestContext.Current.CancellationToken);

        Assert.Equal(isKept, response.Headers.GetValues("X-Correlation-Id").Single() == sent);
    }
}
