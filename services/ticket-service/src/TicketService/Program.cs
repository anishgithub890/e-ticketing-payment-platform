using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;
using TicketService.Backoffice;
using TicketService.Catalog;
using TicketService.Common;
using TicketService.Data;
using TicketService.Orders;
using TicketService.Payments;
using TicketService.Tickets;

const int MaxRequestBytes = 16 * 1024;

var builder = WebApplication.CreateBuilder(args);

builder.Logging.ClearProviders();
builder.Logging.AddJsonConsole(console => console.IncludeScopes = true);
builder.WebHost.ConfigureKestrel(kestrel => kestrel.Limits.MaxRequestBodySize = MaxRequestBytes);

var connectionString = builder.Configuration.GetConnectionString("TicketDb");
if (string.IsNullOrWhiteSpace(connectionString))
{
    throw new InvalidOperationException("ConnectionStrings:TicketDb is required.");
}

builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
builder.Services.AddDbContext<TicketDbContext>((services, options) =>
    options.UseNpgsql(services.GetRequiredService<NpgsqlDataSource>()));

builder.AddRequiredSettings<CheckoutOptions>(CheckoutOptions.Section, options => options.HasUsableKeys(),
    $"needs CurrentKeyId and Keys, each at least {CheckoutOptions.MinimumKeyLength} characters long");
builder.AddRequiredSettings<PaymentServiceOptions>(PaymentServiceOptions.Section, options => options.IsComplete(),
    "needs BaseUrl, ClientId and ClientSecret");

builder.AddRequiredSettings<LedgerServiceOptions>(LedgerServiceOptions.Section, options => options.IsComplete(),
    "needs BaseUrl, ClientId and ClientSecret");
builder.AddRequiredSettings<BackofficeOptions>(BackofficeOptions.Section, options => options.IsComplete(),
    $"needs AdminUsername and an AdminPassword of at least {BackofficeOptions.MinimumPasswordLength} characters");
builder.AddRateLimits();

builder.Services.AddHttpContextAccessor();
builder.Services.AddHttpClient<IPaymentClient, PaymentClient>(UsePaymentService);
builder.Services.AddHttpClient<PaymentReportClient>(UsePaymentService);
builder.Services.AddHttpClient<LedgerReportClient>((services, http) =>
{
    var options = services.GetRequiredService<IOptions<LedgerServiceOptions>>().Value;
    SetUp(http, options.BaseUrl, options.ClientId, options.ClientSecret);
});

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<CheckoutTokens>();
builder.Services.AddScoped<TicketStock>();
builder.Services.AddScoped<OrderCreation>();
builder.Services.AddScoped<OrderCheckout>();
builder.Services.AddScoped<OrderExpiry>();
builder.Services.AddScoped<PaymentEventReceiver>();
builder.Services.AddHostedService<OrderExpiryWorker>();
builder.Services.AddScoped<TicketIssuer>();
builder.Services.AddScoped<OrderTickets>();
builder.Services.AddScoped<MissingTickets>();
builder.Services.AddHostedService<MissingTicketsWorker>();
builder.Services.AddScoped<AdminAccount>();
builder.Services.AddScoped<Reconciliation>();
builder.Services.AddHostedService<AdminAccountSetup>();
builder.Services.AddBackofficeSession();

builder.Services.AddExceptionHandler<ApiExceptionHandler>();
builder.Services.AddOpenApi(options => options.AddDocumentTransformer((document, _, _) =>
{
    // Otherwise the address of whoever generated the file would be published.
    document.Servers = [];
    document.Info.Title = "Ticket Service";
    return Task.CompletedTask;
}));
// Lets the exception handler describe malformed requests in the shared error shape.
builder.Services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = true);
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow;
    options.SerializerOptions.NumberHandling = JsonNumberHandling.Strict;
    options.SerializerOptions.RespectRequiredConstructorParameters = true;
});

var app = builder.Build();

app.UseForwardedHeaders();
app.UseCorrelationId();
app.UseExceptionHandler(_ => { });
app.UseStatusCodePages(context => context.HttpContext.Response.WriteAsJsonAsync(
    ApiResponse.Fail(
        context.HttpContext.Response.StatusCode == StatusCodes.Status404NotFound ? "NOT_FOUND" : "REQUEST_REJECTED",
        "The request could not be handled.",
        CorrelationId.Get(context.HttpContext))));
app.UseServiceClientAuth();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapHealthEndpoints();
app.MapOpenApi("/openapi/{documentName}.json");
app.MapCatalogEndpoints();
app.MapOrderEndpoints();
app.MapBackofficeEndpoints();
await app.RunAsync();

static void UsePaymentService(IServiceProvider services, HttpClient http)
{
    var options = services.GetRequiredService<IOptions<PaymentServiceOptions>>().Value;
    SetUp(http, options.BaseUrl, options.ClientId, options.ClientSecret);
}

static void SetUp(HttpClient http, Uri? baseUrl, string clientId, string clientSecret)
{
    http.BaseAddress = baseUrl;
    http.Timeout = TimeSpan.FromSeconds(3);
    http.DefaultRequestHeaders.Add(ServiceClientAuth.ClientIdHeader, clientId);
    http.DefaultRequestHeaders.Add(ServiceClientAuth.ClientSecretHeader, clientSecret);
}
