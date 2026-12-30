namespace TicketService;

public sealed record ApiError(string Code, string Message);

/// <summary>The response shape shared by every service.</summary>
public sealed record ApiResponse<T>(bool Success, T? Data, ApiError? Error, object? Meta = null);

public static class ApiResponse
{
    public static ApiResponse<T> Ok<T>(T data) => new(true, data, null);

    public static ApiResponse<object> Fail(string code, string message) =>
        new(false, null, new ApiError(code, message));
}
