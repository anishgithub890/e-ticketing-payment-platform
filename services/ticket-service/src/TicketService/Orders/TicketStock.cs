using Microsoft.EntityFrameworkCore;
using TicketService.Data;

namespace TicketService.Orders;

/// <summary>
/// The only code that changes stock. Every method must run inside the caller's transaction,
/// and always updates rows in ticket type order so that two orders cannot deadlock.
/// </summary>
public sealed class TicketStock(TicketDbContext database)
{
    /// <summary>
    /// Reserves in one statement: PostgreSQL checks availability and updates while holding the row lock.
    /// Returns the ticket type that is short of stock, or null when everything was reserved.
    /// </summary>
    public async Task<short?> ReserveAsync(IEnumerable<OrderItem> items, CancellationToken cancellationToken)
    {
        foreach (var item in items.OrderBy(item => item.TicketTypeId))
        {
            var updated = await database.Inventory
                .Where(stock => stock.TicketTypeId == item.TicketTypeId
                    && stock.Quota - stock.Reserved - stock.Sold >= item.Quantity)
                .ExecuteUpdateAsync(
                    set => set.SetProperty(stock => stock.Reserved, stock => stock.Reserved + item.Quantity),
                    cancellationToken);
            if (updated == 0)
            {
                return item.TicketTypeId;
            }
        }

        return null;
    }

    public Task ReleaseAsync(Guid orderId, CancellationToken cancellationToken) =>
        ForEachItemAsync(orderId, (stock, quantity) => stock.ExecuteUpdateAsync(
            set => set.SetProperty(row => row.Reserved, row => row.Reserved - quantity), cancellationToken),
            cancellationToken);

    public Task MarkSoldAsync(Guid orderId, CancellationToken cancellationToken) =>
        ForEachItemAsync(orderId, (stock, quantity) => stock.ExecuteUpdateAsync(
            set => set
                .SetProperty(row => row.Reserved, row => row.Reserved - quantity)
                .SetProperty(row => row.Sold, row => row.Sold + quantity), cancellationToken),
            cancellationToken);

    private async Task ForEachItemAsync(
        Guid orderId, Func<IQueryable<TicketInventory>, int, Task<int>> update, CancellationToken cancellationToken)
    {
        var items = await database.OrderItems.AsNoTracking()
            .Where(item => item.OrderId == orderId)
            .OrderBy(item => item.TicketTypeId)
            .ToListAsync(cancellationToken);
        foreach (var item in items)
        {
            await update(database.Inventory.Where(stock => stock.TicketTypeId == item.TicketTypeId), item.Quantity);
        }
    }
}
