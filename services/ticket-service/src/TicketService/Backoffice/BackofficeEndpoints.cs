using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using TicketService.Common;
using TicketService.Data;

namespace TicketService.Backoffice;

public sealed record InventoryResponse(string Code, string Name, int Quota, int Reserved, int Sold, int Available);

/// <summary>Read-only views for the administrator. Every route needs a session unless it says otherwise.</summary>
public static class BackofficeEndpoints
{
    public static void MapBackofficeEndpoints(this IEndpointRouteBuilder app)
    {
        var backoffice = app.MapGroup(BackofficeSession.CookiePath).RequireAuthorization()
            .AddEndpointFilter(async (context, next) =>
            {
                context.HttpContext.Response.Headers.CacheControl = "no-store";
                return await next(context);
            });

        backoffice.MapPost("/session", BackofficeSession.SignInAsync)
            .AllowAnonymous()
            .RequireRateLimiting(RateLimits.SignIn)
            .WithName("SignIn").WithSummary("Signs the administrator in and sets a session cookie for 8 hours.")
            .WithErrors(400, 401, 429, 503);
        backoffice.MapGet("/session", BackofficeSession.Current)
            .WithName("GetSession").WithSummary("Returns the signed-in administrator.").WithErrors(401);
        backoffice.MapDelete("/session", BackofficeSession.SignOutAsync)
            .WithName("SignOut").WithSummary("Ends the session in this browser.").WithErrors(401);
        backoffice.MapGet("/inventory", ListInventoryAsync)
            .WithName("ListInventory").WithSummary("Quota, held, sold and available tickets.").WithErrors(401, 503);
        backoffice.MapGet("/transactions", ListTransactionsAsync)
            .WithName("ListTransactions").WithSummary("Transactions from the Payment Service, newest first.")
            .WithErrors(400, 401, 503);
        backoffice.MapGet("/journal-entries", ListJournalsAsync)
            .WithName("ListJournalEntries").WithSummary("Journals with their lines from the Ledger Service, newest first.")
            .WithErrors(400, 401, 503);
        backoffice.MapGet("/reconciliation", CompareAsync)
            .WithName("GetReconciliation").WithSummary("Compares paid orders, transactions and ledger revenue.")
            .WithErrors(401, 503);
    }

    private static async Task<Ok<ApiResponse<IReadOnlyList<InventoryResponse>>>> ListInventoryAsync(
        TicketDbContext database, CancellationToken cancellationToken)
    {
        IReadOnlyList<InventoryResponse> inventory = await database.TicketTypes
            .OrderBy(type => type.Id)
            .Select(type => new InventoryResponse(
                type.Code, type.Name, type.Inventory!.Quota, type.Inventory.Reserved, type.Inventory.Sold,
                type.Inventory.Quota - type.Inventory.Reserved - type.Inventory.Sold))
            .ToListAsync(cancellationToken);
        return TypedResults.Ok(ApiResponse.Ok(inventory));
    }

    private static async Task<Ok<PagedResponse<TransactionResponse>>> ListTransactionsAsync(
        PaymentReportClient payments, CancellationToken cancellationToken, int page = 1, int limit = PageQuery.DefaultLimit) =>
        TypedResults.Ok(await payments.ListTransactionsAsync(PageQuery.Create(page, limit), cancellationToken));

    private static async Task<Ok<PagedResponse<JournalResponse>>> ListJournalsAsync(
        LedgerReportClient ledger, CancellationToken cancellationToken, int page = 1, int limit = PageQuery.DefaultLimit) =>
        TypedResults.Ok(await ledger.ListJournalsAsync(PageQuery.Create(page, limit), cancellationToken));

    private static async Task<Ok<ApiResponse<ReconciliationResponse>>> CompareAsync(
        Reconciliation reconciliation, CancellationToken cancellationToken) =>
        TypedResults.Ok(ApiResponse.Ok(await reconciliation.CompareAsync(cancellationToken)));
}
