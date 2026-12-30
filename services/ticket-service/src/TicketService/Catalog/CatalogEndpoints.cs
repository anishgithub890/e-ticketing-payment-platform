using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using TicketService.Common;
using TicketService.Data;

namespace TicketService.Catalog;

public sealed record TicketTypeResponse(
    string Code, string Name, long PriceMinor, string Currency, int Quota, int Available);

public static class CatalogEndpoints
{
    public static void MapCatalogEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/ticket-types", ListAsync)
            .WithName("ListTicketTypes")
            .WithSummary("Lists ticket types with price and current availability.");

    private static async Task<Ok<ApiResponse<IReadOnlyList<TicketTypeResponse>>>> ListAsync(
        TicketDbContext database, CancellationToken cancellationToken)
    {
        IReadOnlyList<TicketTypeResponse> types = await database.TicketTypes
            .OrderBy(type => type.Id)
            .Select(type => new TicketTypeResponse(
                type.Code, type.Name, type.PriceMinor, type.Currency, type.Inventory!.Quota,
                type.Inventory.Quota - type.Inventory.Reserved - type.Inventory.Sold))
            .ToListAsync(cancellationToken);
        return TypedResults.Ok(ApiResponse.Ok(types));
    }
}
