using System.Text.RegularExpressions;

namespace TicketService.Common;

/// <summary>Gives each request an ID that follows it through logs and calls to other services.</summary>
public static partial class CorrelationId
{
    public const string Header = "X-Correlation-Id";

    public static string? Get(HttpContext? context) => context?.Items[Header] as string;

    public static void UseCorrelationId(this WebApplication app) =>
        app.Use(async (context, next) =>
        {
            var received = context.Request.Headers[Header].ToString();
            // Only a safe format is accepted, because the value is written to logs.
            var id = SafeId().IsMatch(received) ? received : Guid.NewGuid().ToString();
            context.Items[Header] = id;
            context.Response.Headers[Header] = id;

            using (app.Logger.BeginScope(new Dictionary<string, object> { ["CorrelationId"] = id }))
            {
                await next(context);
            }
        });

    [GeneratedRegex(@"\A[A-Za-z0-9-]{1,64}\z")]
    private static partial Regex SafeId();
}
