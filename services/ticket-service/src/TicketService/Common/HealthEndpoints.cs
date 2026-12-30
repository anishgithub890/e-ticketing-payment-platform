using Npgsql;

namespace TicketService.Common;

public sealed record HealthStatus(string Status);

public static partial class HealthEndpoints
{
    public static void MapHealthEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/health/live", () => ApiResponse.Ok(new HealthStatus("live")));
        app.MapGet("/health/ready", CheckReadyAsync);
    }

    private static async Task<IResult> CheckReadyAsync(
        NpgsqlDataSource database, ILogger<Program> logger, CancellationToken cancellationToken)
    {
        try
        {
            await using var command = database.CreateCommand("SELECT 1");
            await command.ExecuteScalarAsync(cancellationToken);
            return Results.Ok(ApiResponse.Ok(new HealthStatus("ready")));
        }
        catch (NpgsqlException exception)
        {
            LogNotReady(logger, exception);
            return Results.Json(
                ApiResponse.Fail("NOT_READY", "The database is not reachable."),
                statusCode: StatusCodes.Status503ServiceUnavailable);
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Readiness check failed")]
    private static partial void LogNotReady(ILogger logger, Exception exception);
}
