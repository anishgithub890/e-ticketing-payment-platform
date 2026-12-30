namespace TicketService.Common;

public sealed record ApiError(string Code, string Message, IReadOnlyList<string> Details);

public sealed record ApiMeta(string? CorrelationId);

/// <summary>The response shape shared by every service.</summary>
public sealed record ApiResponse<T>(bool Success, T? Data, ApiError? Error, ApiMeta? Meta);

public static class ApiResponse
{
    public static ApiResponse<T> Ok<T>(T data) => new(true, data, null, null);

    public static ApiResponse<object> Fail(
        string code, string message, string? correlationId = null, IReadOnlyList<string>? details = null) =>
        new(false, null, new ApiError(code, message, details ?? []), new ApiMeta(correlationId));
}
