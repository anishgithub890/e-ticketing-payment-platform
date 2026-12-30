using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace TicketService.Tests.Backoffice;

public sealed class SessionTests(TestDatabase database) : DatabaseTest(database)
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Signing_in_opens_a_strict_session_that_signing_out_ends()
    {
        await App.SetUpAdminAsync();

        var signedIn = await App.SignInAsync();
        var current = await App.Client.GetAsync("/api/backoffice/session", Token);
        var signedOut = await App.Client.DeleteAsync("/api/backoffice/session", Token);
        var after = await App.Client.GetAsync("/api/backoffice/session", Token);

        var cookie = Assert.Single(signedIn.Headers.GetValues("Set-Cookie"));
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("path=/api/backoffice", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("\"username\":\"admin\"", await current.Content.ReadAsStringAsync(Token), StringComparison.Ordinal);
        Assert.Equal("no-store", current.Headers.CacheControl?.ToString());
        Assert.Equal(HttpStatusCode.OK, signedOut.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, after.StatusCode);
        Assert.Equal("SIGN_IN_REQUIRED", await TestApp.ErrorCodeAsync(after));
    }

    [Fact]
    public async Task Behind_https_the_cookie_is_secure()
    {
        await App.SetUpAdminAsync();
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/backoffice/session")
        {
            Content = JsonContent.Create(new { username = TestApp.AdminName, password = TestApp.AdminPassword }),
        };
        request.Headers.Add("X-Forwarded-Proto", "https");

        var response = await App.Client.SendAsync(request, Token);

        Assert.Contains("; secure", response.Headers.GetValues("Set-Cookie").Single(), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Every_backoffice_route_refuses_access_without_a_session()
    {
        var routes = App.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .Where(route => route.RoutePattern.RawText!.Contains("backoffice", StringComparison.OrdinalIgnoreCase))
            .SelectMany(route => route.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods
                .Select(method => (Method: method, Path: route.RoutePattern.RawText!)))
            .Where(route => route != ("POST", "/api/backoffice/session"))
            .ToList();

        Assert.Equal(6, routes.Count);
        foreach (var (method, path) in routes)
        {
            var response = await App.Client.SendAsync(new HttpRequestMessage(new HttpMethod(method), path), Token);
            Assert.True(response.StatusCode == HttpStatusCode.Unauthorized, $"{method} {path} gave {response.StatusCode}");
        }
    }

    [Theory]
    [InlineData("admin", "wrong-password")]
    [InlineData("nobody", TestApp.AdminPassword)]
    [InlineData("", "")]
    [InlineData(null, null)]
    [InlineData("admin\0", TestApp.AdminPassword)]
    public async Task Wrong_names_and_passwords_get_the_same_answer(string? username, string? password)
    {
        await App.SetUpAdminAsync();

        var response = await App.SignInAsync(username!, password!);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("SIGN_IN_FAILED", await TestApp.ErrorCodeAsync(response));
        Assert.False(response.Headers.Contains("Set-Cookie"));
    }

    [Fact]
    public async Task A_forged_cookie_is_refused()
    {
        var request = new HttpRequestMessage(HttpMethod.Get, "/api/backoffice/inventory");
        request.Headers.Add("Cookie", "backoffice_session=forged");

        Assert.Equal(HttpStatusCode.Unauthorized, (await App.Client.SendAsync(request, Token)).StatusCode);
    }

    [Fact]
    public async Task A_session_ends_after_eight_hours_even_when_used()
    {
        await App.SetUpAdminAsync();
        await App.SignInAsync();

        App.Time.Advance(TimeSpan.FromHours(7.9));
        var before = await App.Client.GetAsync("/api/backoffice/session", Token);
        App.Time.Advance(TimeSpan.FromHours(0.2));
        var after = await App.Client.GetAsync("/api/backoffice/session", Token);

        Assert.Equal((HttpStatusCode.OK, HttpStatusCode.Unauthorized), (before.StatusCode, after.StatusCode));
    }

    [Fact]
    public async Task Changing_the_configured_administrator_replaces_the_old_one()
    {
        await App.SetUpAdminAsync();
        await App.SetUpAdminAsync();
        await App.SetUpAdminAsync(password: "another-test-password");
        Assert.Equal(HttpStatusCode.Unauthorized, (await App.SignInAsync()).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await App.SignInAsync(password: "another-test-password")).StatusCode);

        await App.SetUpAdminAsync("second");

        Assert.Equal(HttpStatusCode.Unauthorized, (await App.SignInAsync(password: "another-test-password")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await App.SignInAsync("second")).StatusCode);
        Assert.Equal(1L, await Database.ScalarAsync<long>("SELECT count(*) FROM admin_users"));
    }

    [Fact]
    public async Task The_password_is_stored_only_as_a_hash()
    {
        await App.SetUpAdminAsync();

        var stored = await Database.ScalarAsync<string>("SELECT password_hash FROM admin_users");

        Assert.DoesNotContain(TestApp.AdminPassword, stored, StringComparison.Ordinal);
        Assert.True(stored.Length > 60);
    }
}
