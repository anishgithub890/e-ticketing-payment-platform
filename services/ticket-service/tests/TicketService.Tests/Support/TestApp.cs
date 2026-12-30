using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using TicketService.Backoffice;
using TicketService.Common;
using TicketService.Orders;
using TicketService.Payments;
using TicketService.Tickets;

namespace TicketService.Tests;

public sealed class AdjustableTime : TimeProvider
{
    private TimeSpan _offset;

    public void Advance(TimeSpan by) => _offset += by;

    public override DateTimeOffset GetUtcNow() => base.GetUtcNow() + _offset;
}

/// <summary>Behaves like the agreed Payment Service contract, kept in memory.</summary>
public sealed class FakePaymentService : IPaymentClient
{
    private readonly Lock _lock = new();
    private readonly Dictionary<Guid, (Guid Id, PaymentRegistration Registration, string Status)> _byOrder = [];

    public bool IsDown { get; set; }

    public int RegisterCalls { get; private set; }

    /// <summary>Runs after a cancellation, so a test can hold several callers at that exact point.</summary>
    public Func<Task> AfterCancel { get; set; } = () => Task.CompletedTask;

    public Guid? PaymentFor(Guid orderId) => _byOrder.TryGetValue(orderId, out var payment) ? payment.Id : null;

    public string? StatusFor(Guid orderId) => _byOrder.TryGetValue(orderId, out var payment) ? payment.Status : null;

    public PaymentRegistration RegistrationFor(Guid orderId) => _byOrder[orderId].Registration;

    public void MarkSucceeded(Guid orderId) => _byOrder[orderId] = _byOrder[orderId] with { Status = "SUCCEEDED" };

    public Task<Guid> RegisterAsync(Guid orderId, PaymentRegistration registration, CancellationToken cancellationToken)
    {
        ThrowIfDown();
        lock (_lock)
        {
            RegisterCalls++;
            if (!_byOrder.TryGetValue(orderId, out var payment))
            {
                payment = (Guid.NewGuid(), registration, "CREATED");
                _byOrder[orderId] = payment;
            }

            return payment.Registration == registration
                ? Task.FromResult(payment.Id)
                : throw new PaymentServiceUnavailableException("REGISTRATION_CONFLICT");
        }
    }

    public async Task<bool> TryCancelAsync(Guid paymentId, CancellationToken cancellationToken)
    {
        ThrowIfDown();
        var isCancelled = Cancel(paymentId);
        await AfterCancel();
        return isCancelled;
    }

    private bool Cancel(Guid paymentId)
    {
        lock (_lock)
        {
            var (orderId, payment) = _byOrder.Single(entry => entry.Value.Id == paymentId);
            if (payment.Status is "SUCCEEDED" or "PROCESSING")
            {
                return false;
            }

            _byOrder[orderId] = payment with { Status = "CANCELLED" };
            return true;
        }
    }

    private void ThrowIfDown()
    {
        if (IsDown)
        {
            throw new PaymentServiceUnavailableException("down");
        }
    }
}

public sealed class TestApp : IAsyncDisposable
{
    public const string FirstKey = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    public const string SecondKey = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    public const string AdminName = "admin";
    public const string AdminPassword = "admin-test-password";
    public const string PaymentClientSecret = "payment-service-test-secret";

    private readonly WebApplicationFactory<Program> _factory;

    public TestApp(string connectionString, Dictionary<string, string>? settings = null)
    {
        _factory = new WebApplicationFactory<Program>().WithWebHostBuilder(host =>
        {
            foreach (var (key, value) in DefaultSettings(connectionString).Concat(settings ?? []))
            {
                host.UseSetting(key, value);
            }

            host.ConfigureTestServices(services =>
            {
                services.AddSingleton<TimeProvider>(Time);
                services.AddSingleton<IPaymentClient>(Payments);
                // Tests run this work themselves, so the timers must not interfere.
                services.Remove(services.Single(service => service.ImplementationType == typeof(OrderExpiryWorker)));
                services.Remove(services.Single(service => service.ImplementationType == typeof(MissingTicketsWorker)));
                services.Remove(services.Single(service => service.ImplementationType == typeof(AdminAccountSetup)));
                services.AddHttpClient<PaymentReportClient>().ConfigurePrimaryHttpMessageHandler(() => Reports);
                services.AddHttpClient<LedgerReportClient>().ConfigurePrimaryHttpMessageHandler(() => Reports);
            });
        });
        Client = _factory.CreateClient();
    }

    public AdjustableTime Time { get; } = new();

    public FakePaymentService Payments { get; } = new();

    public FakeReports Reports { get; } = new();

    public HttpClient Client { get; }

    public IServiceProvider Services => _factory.Services;

    public static Dictionary<string, string> DefaultSettings(string connectionString) => new()
    {
        ["ConnectionStrings:TicketDb"] = connectionString,
        ["Checkout:CurrentKeyId"] = "k1",
        ["Checkout:Keys:k1"] = FirstKey,
        ["PaymentService:BaseUrl"] = "http://payment.invalid",
        ["PaymentService:ClientId"] = "ticket-service",
        ["PaymentService:ClientSecret"] = "ticket-service-test-secret",
        ["LedgerService:BaseUrl"] = "http://ledger.invalid",
        ["LedgerService:ClientId"] = "ticket-service",
        ["LedgerService:ClientSecret"] = "ticket-service-test-secret",
        ["Backoffice:AdminUsername"] = AdminName,
        ["Backoffice:AdminPassword"] = AdminPassword,
        // The limits have their own tests. Other tests send many requests from one address.
        ["RateLimits:OrdersPerMinute"] = "10000",
        ["RateLimits:SignInsPerMinute"] = "10000",
        ["ServiceClients:payment-service"] = Convert.ToHexString(CheckoutTokens.Hash(PaymentClientSecret)),
    };

    public Task<HttpResponseMessage> PostOrderAsync(object body, Guid? key = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/orders") { Content = JsonContent.Create(body) };
        request.Headers.Add("Idempotency-Key", (key ?? Guid.NewGuid()).ToString());
        return Client.SendAsync(request);
    }

    public Task<HttpResponseMessage> OrderAsync(string code, int quantity, Guid? key = null) =>
        PostOrderAsync(new { items = new[] { new { code, quantity } } }, key);

    public async Task<OrderResponse> CreateOrderAsync(string code, int quantity, Guid? key = null)
    {
        var response = await OrderAsync(code, quantity, key);
        response.EnsureSuccessStatusCode();
        return await ReadAsync<OrderResponse>(response);
    }

    public Task<HttpResponseMessage> GetOrderAsync(Guid orderId, string? token) =>
        SendWithTokenAsync(HttpMethod.Get, $"/api/orders/{orderId}", token);

    public Task<HttpResponseMessage> GetTicketsAsync(Guid orderId, string? token) =>
        SendWithTokenAsync(HttpMethod.Get, $"/api/orders/{orderId}/tickets", token);

    public Task<HttpResponseMessage> StartPaymentAsync(OrderResponse order) =>
        SendWithTokenAsync(HttpMethod.Post, $"/api/orders/{order.OrderId}/payment", order.CheckoutToken);

    public Task<HttpResponseMessage> SendEventAsync(
        PaymentEvent paymentEvent, string? secret = PaymentClientSecret, string clientId = "payment-service")
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/internal/payment-events")
        {
            Content = JsonContent.Create(paymentEvent),
        };
        request.Headers.Add(ServiceClientAuth.ClientIdHeader, clientId);
        if (secret is not null)
        {
            request.Headers.Add(ServiceClientAuth.ClientSecretHeader, secret);
        }

        return Client.SendAsync(request);
    }

    public async Task SetUpAdminAsync(string username = AdminName, string password = AdminPassword)
    {
        await using var scope = _factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<AdminAccount>().ApplyAsync(
            new BackofficeOptions { AdminUsername = username, AdminPassword = password }, default);
    }

    public Task<HttpResponseMessage> SignInAsync(string username = AdminName, string password = AdminPassword) =>
        Client.PostAsJsonAsync("/api/backoffice/session", new { username, password });

    public async Task<int> RunExpiryAsync()
    {
        await using var scope = _factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<OrderExpiry>().ExpireDueOrdersAsync(default);
    }

    public async Task<int> IssueMissingTicketsAsync()
    {
        await using var scope = _factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<MissingTickets>().IssueAsync(default);
    }

    public static PaymentEvent EventFor(OrderResponse order, Guid paymentId) => new(
        Guid.NewGuid(), "payment.succeeded", DateTimeOffset.UtcNow, "test",
        new PaymentEventData(
            paymentId, order.OrderId, Guid.NewGuid(), $"TXN-{Guid.NewGuid():N}", order.TotalMinor, order.Currency, "CARD"));

    public static async Task<T> ReadAsync<T>(HttpResponseMessage response)
    {
        var body = await response.Content.ReadFromJsonAsync<ApiResponse<T>>();
        return body!.Data!;
    }

    public static async Task<string> ErrorCodeAsync(HttpResponseMessage response)
    {
        var body = await response.Content.ReadFromJsonAsync<ApiResponse<JsonElement?>>();
        return body!.Error!.Code;
    }

    public async ValueTask DisposeAsync()
    {
        Client.Dispose();
        await _factory.DisposeAsync();
    }

    private Task<HttpResponseMessage> SendWithTokenAsync(HttpMethod method, string path, string? token)
    {
        var request = new HttpRequestMessage(method, path);
        if (token is not null)
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }

        return Client.SendAsync(request);
    }
}

/// <summary>Gives each test an empty database and a fresh application.</summary>
public abstract class DatabaseTest(TestDatabase database) : Xunit.IAsyncLifetime
{
    protected TestDatabase Database { get; } = database;

    protected TestApp App { get; private set; } = null!;

    public async ValueTask InitializeAsync()
    {
        await Database.ResetAsync();
        App = new TestApp(Database.AppConnectionString);
    }

    public async ValueTask DisposeAsync()
    {
        await App.DisposeAsync();
        GC.SuppressFinalize(this);
    }
}
