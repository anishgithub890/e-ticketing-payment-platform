using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http.HttpResults;
using TicketService.Common;

namespace TicketService.Backoffice;

public sealed record SignInRequest(string Username, string Password);

public sealed record SessionResponse(string Username);

public sealed record SignedOutResponse(bool SignedOut);

public static partial class BackofficeSession
{
    public const string CookieName = "backoffice_session";
    public const string CookiePath = "/api/backoffice";
    private const int MaxFieldLength = 200;
    private static readonly TimeSpan SessionLength = TimeSpan.FromHours(8);

    public static void AddBackofficeSession(this IServiceCollection services)
    {
        // Session keys live in memory only, so a restart signs everyone out.
        services.AddDataProtection().UseEphemeralDataProtectionProvider();
        services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(options =>
        {
            options.Cookie.Name = CookieName;
            options.Cookie.Path = CookiePath;
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Strict;
            // Secure behind HTTPS. Plain HTTP is used only on localhost.
            options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
            options.ExpireTimeSpan = SessionLength;
            options.SlidingExpiration = false;
            // An API answers with a status, not with a redirect to a page.
            options.Events.OnRedirectToLogin = _ => throw NotSignedIn();
            options.Events.OnRedirectToAccessDenied = _ => throw NotSignedIn();
        });
        services.AddAuthorization();
    }

    public static async Task<Ok<ApiResponse<SessionResponse>>> SignInAsync(
        SignInRequest request, AdminAccount admin, HttpContext context, ILogger<AdminAccount> logger,
        CancellationToken cancellationToken)
    {
        // Long input would only cost hashing time. A JSON null also gets past the type.
        var isPlausible = request is { Username.Length: <= MaxFieldLength, Password.Length: <= MaxFieldLength }
            && !request.Username.Contains('\0', StringComparison.Ordinal);
        var username = isPlausible
            ? await admin.VerifyAsync(request.Username.Trim(), request.Password, cancellationToken)
            : null;
        if (username is null)
        {
            LogRefused(logger);
            throw ApiException.Unauthorized("SIGN_IN_FAILED", "The username or password is wrong.");
        }

        var identity = new ClaimsIdentity(
            [new Claim(ClaimTypes.Name, username)], CookieAuthenticationDefaults.AuthenticationScheme);
        await context.SignInAsync(new ClaimsPrincipal(identity));
        LogSignedIn(logger, username);
        return TypedResults.Ok(ApiResponse.Ok(new SessionResponse(username)));
    }

    public static Ok<ApiResponse<SessionResponse>> Current(ClaimsPrincipal user) =>
        TypedResults.Ok(ApiResponse.Ok(new SessionResponse(user.Identity?.Name ?? "")));

    public static async Task<Ok<ApiResponse<SignedOutResponse>>> SignOutAsync(
        HttpContext context, ClaimsPrincipal user, ILogger<AdminAccount> logger)
    {
        await context.SignOutAsync();
        LogSignedOut(logger, user.Identity?.Name);
        return TypedResults.Ok(ApiResponse.Ok(new SignedOutResponse(true)));
    }

    // The name that was tried is not logged: people sometimes type their password there.
    [LoggerMessage(Level = LogLevel.Warning, Message = "A backoffice sign-in was refused")]
    private static partial void LogRefused(ILogger logger);

    [LoggerMessage(Level = LogLevel.Information, Message = "{Username} signed in to the backoffice")]
    private static partial void LogSignedIn(ILogger logger, string username);

    [LoggerMessage(Level = LogLevel.Information, Message = "{Username} signed out of the backoffice")]
    private static partial void LogSignedOut(ILogger logger, string? username);

    private static ApiException NotSignedIn() => ApiException.Unauthorized("SIGN_IN_REQUIRED", "Please sign in.");
}
