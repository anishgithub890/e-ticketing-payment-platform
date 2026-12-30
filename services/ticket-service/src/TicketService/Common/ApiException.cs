namespace TicketService.Common;

/// <summary>A failure the caller should see, with a stable code and a safe message.</summary>
public sealed class ApiException(int status, string code, string message, IReadOnlyList<string>? details = null,
    Exception? inner = null)
    : Exception(message, inner)
{
    public int Status { get; } = status;

    public string Code { get; } = code;

    public IReadOnlyList<string> Details { get; } = details ?? [];

    public static ApiException Unauthorized(string code, string message) =>
        new(StatusCodes.Status401Unauthorized, code, message);

    public static ApiException NotFound(string code, string message) =>
        new(StatusCodes.Status404NotFound, code, message);

    public static ApiException Conflict(string code, string message) =>
        new(StatusCodes.Status409Conflict, code, message);

    public static ApiException Invalid(string code, string message, IReadOnlyList<string>? details = null) =>
        new(StatusCodes.Status422UnprocessableEntity, code, message, details);

    public static ApiException Unavailable(string code, string message) =>
        new(StatusCodes.Status503ServiceUnavailable, code, message);
}
