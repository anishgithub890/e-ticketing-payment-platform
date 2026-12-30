using System.Security.Cryptography;
using System.Text;
using TicketService.Common;

namespace TicketService.Orders;

public static class OrderRequestRules
{
    public const int MaxItems = 3;
    public const int MaxQuantity = 10;

    /// <summary>Checks everything that needs no database, and reports all problems at once.</summary>
    public static void Validate(CreateOrderRequest request)
    {
        // JSON may contain null where the type says otherwise.
        if (request.Items is null || request.Items.Any(item => item?.Code is null))
        {
            throw Invalid(["Each item needs a ticket type and a quantity."]);
        }

        var problems = new[]
        {
            request.Items.Count is < 1 or > MaxItems ? $"Choose between 1 and {MaxItems} ticket types." : null,
            // PostgreSQL cannot store a NUL character, so such a code would fail in the database.
            request.Items.Any(item => item.Code.Any(char.IsControl)) ? "Unknown ticket type." : null,
            request.Items.DistinctBy(item => item.Code).Count() != request.Items.Count
                ? "Each ticket type can appear only once." : null,
            request.Items.Any(item => item.Quantity is < 1 or > MaxQuantity)
                ? $"Choose between 1 and {MaxQuantity} tickets of each type." : null,
        }.OfType<string>().ToArray();

        if (problems.Length > 0)
        {
            throw Invalid(problems);
        }
    }

    /// <summary>Items are sorted first, so listing them in another order is still the same request.</summary>
    public static byte[] Fingerprint(CreateOrderRequest request)
    {
        var lines = request.Items
            .OrderBy(item => item.Code, StringComparer.Ordinal)
            .Select(item => $"{item.Code}:{item.Quantity}");
        return SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\n', lines)));
    }

    public static ApiException Invalid(IReadOnlyList<string> problems) =>
        ApiException.Invalid("VALIDATION_FAILED", "Please check your ticket selection.", problems);
}
