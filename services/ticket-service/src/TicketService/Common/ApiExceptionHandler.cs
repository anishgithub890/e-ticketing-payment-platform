using Microsoft.AspNetCore.Diagnostics;
using Npgsql;

namespace TicketService.Common;

/// <summary>Turns every exception into the shared error shape. Unexpected ones are logged, never exposed.</summary>
public sealed partial class ApiExceptionHandler(ILogger<ApiExceptionHandler> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(
        HttpContext context, Exception exception, CancellationToken cancellationToken)
    {
        var error = ToApiException(exception);
        if (error.Status >= StatusCodes.Status500InternalServerError)
        {
            LogFailure(logger, exception, error.Code);
        }

        context.Response.StatusCode = error.Status;
        await context.Response.WriteAsJsonAsync(
            ApiResponse.Fail(error.Code, error.Message, CorrelationId.Get(context), error.Details), cancellationToken);
        return true;
    }

    private static ApiException ToApiException(Exception exception) => exception switch
    {
        ApiException known => known,
        BadHttpRequestException bad => new ApiException(
            bad.StatusCode, "INVALID_REQUEST", "The request is malformed or contains unknown fields."),
        _ when IsDatabaseBusy(exception) => ApiException.Unavailable(
            "SERVICE_BUSY", "The service is busy. Please try again."),
        _ => new ApiException(
            StatusCodes.Status500InternalServerError, "INTERNAL_ERROR", "Something went wrong. Please try again."),
    };

    // EF Core wraps database errors, so the inner exceptions are checked too.
    private static bool IsDatabaseBusy(Exception? exception) => exception switch
    {
        null => false,
        PostgresException { SqlState: PostgresErrorCodes.QueryCanceled } => true,
        NpgsqlException { IsTransient: true } => true,
        _ => IsDatabaseBusy(exception.InnerException),
    };

    [LoggerMessage(Level = LogLevel.Error, Message = "Request failed with {Code}")]
    private static partial void LogFailure(ILogger logger, Exception exception, string code);
}
