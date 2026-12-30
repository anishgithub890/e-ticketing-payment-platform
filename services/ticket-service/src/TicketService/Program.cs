using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;
using TicketService.Catalog;
using TicketService.Common;
using TicketService.Data;
using TicketService.Orders;
using TicketService.Payments;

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

builder.Services.AddHttpContextAccessor();
builder.Services.AddHttpClient<IPaymentClient, PaymentClient>((services, http) =>
{
    var options = services.GetRequiredService<IOptions<PaymentServiceOptions>>().Value;
    http.BaseAddress = options.BaseUrl;
    http.Timeout = TimeSpan.FromSeconds(3);
    http.DefaultRequestHeaders.Add(ServiceClientAuth.ClientIdHeader, options.ClientId);
    http.DefaultRequestHeaders.Add(ServiceClientAuth.ClientSecretHeader, options.ClientSecret);
});

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<CheckoutTokens>();
builder.Services.AddScoped<TicketStock>();
builder.Services.AddScoped<OrderCreation>();
builder.Services.AddScoped<OrderCheckout>();
builder.Services.AddScoped<OrderExpiry>();
builder.Services.AddScoped<PaymentEventReceiver>();
builder.Services.AddHostedService<OrderExpiryWorker>();

builder.Services.AddExceptionHandler<ApiExceptionHandler>();
builder.Services.AddOpenApi();
// Lets the exception handler describe malformed requests in the shared error shape.
builder.Services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = true);
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow;
    options.SerializerOptions.NumberHandling = JsonNumberHandling.Strict;
    options.SerializerOptions.RespectRequiredConstructorParameters = true;
});

var app = builder.Build();

app.UseCorrelationId();
app.UseExceptionHandler(_ => { });
app.UseStatusCodePages(context => context.HttpContext.Response.WriteAsJsonAsync(
    ApiResponse.Fail(
        context.HttpContext.Response.StatusCode == StatusCodes.Status404NotFound ? "NOT_FOUND" : "REQUEST_REJECTED",
        "The request could not be handled.",
        CorrelationId.Get(context.HttpContext))));
app.UseServiceClientAuth();

app.MapHealthEndpoints();
app.MapOpenApi("/openapi/{documentName}.json");
app.MapCatalogEndpoints();
app.MapOrderEndpoints();
app.Run();
