using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;

namespace TicketService.Orders;

public sealed class CheckoutOptions
{
    public const string Section = "Checkout";
    public const int MinimumKeyLength = 32;

    public TimeSpan ReservationTime { get; init; } = TimeSpan.FromMinutes(10);

    /// <summary>How long after ordering the customer can still view the order.</summary>
    public TimeSpan ViewingTime { get; init; } = TimeSpan.FromHours(24);

    public string CurrentKeyId { get; init; } = "";

    /// <summary>The current key plus previous keys, which stay for 24 hours after a rotation.</summary>
    public Dictionary<string, string> Keys { get; init; } = [];

    public bool HasUsableKeys() =>
        Keys.ContainsKey(CurrentKeyId) && Keys.Values.All(key => key.Length >= MinimumKeyLength);
}

/// <summary>
/// The checkout token proves that a browser created an order. It is derived from the order ID,
/// so a retried request gets the same token without the token itself ever being stored.
/// </summary>
public sealed class CheckoutTokens(IOptions<CheckoutOptions> options)
{
    private readonly CheckoutOptions _options = options.Value;

    public string CurrentKeyId => _options.CurrentKeyId;

    /// <summary>Returns null when the key was removed, because such a token would no longer work.</summary>
    public string? Derive(Guid orderId, string keyId)
    {
        if (!_options.Keys.TryGetValue(keyId, out var key))
        {
            return null;
        }

        var signature = HMACSHA256.HashData(
            Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes($"checkout-v1:{orderId}"));
        return Base64Url.EncodeToString(signature);
    }

    public static byte[] Hash(string token) => SHA256.HashData(Encoding.UTF8.GetBytes(token));

    /// <summary>Checks against the stored hash. Removing a key revokes its tokens.</summary>
    public bool IsValid(string token, byte[] storedHash, string keyId) =>
        _options.Keys.ContainsKey(keyId) && CryptographicOperations.FixedTimeEquals(Hash(token), storedHash);
}
