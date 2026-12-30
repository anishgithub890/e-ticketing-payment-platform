using System.Security.Cryptography;
using System.Text;

namespace TicketService.Common;

/// <summary>
/// Protects every route below /internal. Each calling service has its own ID and secret.
/// Only the SHA-256 hash of the secret is configured here.
/// </summary>
public static class ServiceClientAuth
{
    public const string ClientIdHeader = "X-Client-Id";
    public const string ClientSecretHeader = "X-Client-Secret";
    public const string ConfigurationSection = "ServiceClients";

    public static void UseServiceClientAuth(this WebApplication app)
    {
        var secretHashes = LoadSecretHashes(app.Configuration);

        app.UseWhen(
            context => context.Request.Path.StartsWithSegments("/internal", StringComparison.OrdinalIgnoreCase),
            branch => branch.Use(async (context, next) =>
            {
                if (!IsKnownClient(secretHashes, context.Request.Headers))
                {
                    throw ApiException.Unauthorized("INVALID_CLIENT", "Valid service credentials are required.");
                }

                await next(context);
            }));
    }

    private static bool IsKnownClient(IReadOnlyDictionary<string, byte[]> secretHashes, IHeaderDictionary headers)
    {
        var secretHash = SHA256.HashData(Encoding.UTF8.GetBytes(headers[ClientSecretHeader].ToString()));
        return secretHashes.TryGetValue(headers[ClientIdHeader].ToString(), out var expected)
            && CryptographicOperations.FixedTimeEquals(secretHash, expected);
    }

    private static Dictionary<string, byte[]> LoadSecretHashes(IConfiguration configuration)
    {
        var hashes = configuration.GetSection(ConfigurationSection).GetChildren()
            .ToDictionary(client => client.Key, client => ParseHash(client.Key, client.Value), StringComparer.Ordinal);
        return hashes.Count > 0
            ? hashes
            : throw new InvalidOperationException($"{ConfigurationSection} needs at least one client.");
    }

    private static byte[] ParseHash(string client, string? value) =>
        value is { Length: 64 } && value.All(char.IsAsciiHexDigit)
            ? Convert.FromHexString(value)
            : throw new InvalidOperationException($"{ConfigurationSection}:{client} must be a SHA-256 hash in hex.");
}
