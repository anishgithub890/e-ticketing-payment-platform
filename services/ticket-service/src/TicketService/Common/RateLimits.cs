using System.Globalization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;

namespace TicketService.Common;

/// <summary>Requests per minute from one visitor address.</summary>
public sealed class RateLimitOptions
{
    public const string Section = "RateLimits";

    public int OrdersPerMinute { get; init; } = 30;

    public int SignInsPerMinute { get; init; } = 10;

    public bool IsUsable() => OrdersPerMinute > 0 && SignInsPerMinute > 0;
}

public static class RateLimits
{
    public const string Orders = "orders";
    public const string SignIn = "sign-in";

    public static void AddRateLimits(this WebApplicationBuilder builder)
    {
        builder.AddRequiredSettings<RateLimitOptions>(
            RateLimitOptions.Section, options => options.IsUsable(), "must be above zero");
        var limits = builder.Configuration.GetSection(RateLimitOptions.Section).Get<RateLimitOptions>() ?? new();
        builder.Services.AddRateLimiter(options =>
        {
            options.AddPolicy(Orders, context => PerVisitor(context, limits.OrdersPerMinute));
            options.AddPolicy(SignIn, context => PerVisitor(context, limits.SignInsPerMinute));
            options.OnRejected = async (context, cancellationToken) =>
            {
                if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                {
                    context.HttpContext.Response.Headers.RetryAfter =
                        ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
                }

                // Written here because the exception handler would remove the Retry-After header.
                context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
                await context.HttpContext.Response.WriteAsJsonAsync(
                    ApiResponse.Fail(
                        "TOO_MANY_REQUESTS", "Too many requests. Please wait a minute and try again.",
                        CorrelationId.Get(context.HttpContext)),
                    cancellationToken);
            };
        });

        // Only the proxy in front can reach this service, and it overwrites these headers.
        // One step back is therefore the visitor, and anything a visitor adds is ignored.
        builder.Services.Configure<ForwardedHeadersOptions>(options =>
        {
            options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            options.ForwardLimit = 1;
            options.KnownIPNetworks.Clear();
            options.KnownProxies.Clear();
        });
    }

    private static RateLimitPartition<string> PerVisitor(HttpContext context, int perMinute) =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = perMinute, Window = TimeSpan.FromMinutes(1) });
}
