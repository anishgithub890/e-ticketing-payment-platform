using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace TicketService.Data;

/// <summary>Maps the tables created by the SQL files in db/migrations. It never creates tables itself.</summary>
public sealed class TicketDbContext(DbContextOptions<TicketDbContext> options) : DbContext(options)
{
    public DbSet<TicketType> TicketTypes => Set<TicketType>();

    public DbSet<TicketInventory> Inventory => Set<TicketInventory>();

    public DbSet<Order> Orders => Set<Order>();

    public DbSet<OrderItem> OrderItems => Set<OrderItem>();

    public DbSet<AcceptedPaymentEvent> PaymentEvents => Set<AcceptedPaymentEvent>();

    public DbSet<IssuedTicket> IssuedTickets => Set<IssuedTicket>();

    public DbSet<AdminUser> AdminUsers => Set<AdminUser>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<TicketType>(entity =>
        {
            entity.ToTable("ticket_types");
            entity.HasOne(type => type.Inventory).WithOne()
                .HasForeignKey<TicketInventory>(inventory => inventory.TicketTypeId);
        });
        modelBuilder.Entity<TicketInventory>(entity =>
        {
            entity.ToTable("ticket_inventory");
            entity.HasKey(inventory => inventory.TicketTypeId);
        });
        modelBuilder.Entity<Order>(entity =>
        {
            entity.ToTable("orders");
            entity.HasMany(order => order.Items).WithOne().HasForeignKey(item => item.OrderId);
        });
        modelBuilder.Entity<OrderItem>(entity =>
        {
            entity.ToTable("order_items");
            entity.HasKey(item => new { item.OrderId, item.TicketTypeId });
            entity.HasOne(item => item.TicketType).WithMany().HasForeignKey(item => item.TicketTypeId);
        });

        modelBuilder.Entity<AcceptedPaymentEvent>().ToTable("payment_events").HasKey(accepted => accepted.EventId);
        modelBuilder.Entity<IssuedTicket>(entity =>
        {
            entity.ToTable("issued_tickets");
            entity.HasOne(ticket => ticket.TicketType).WithMany().HasForeignKey(ticket => ticket.TicketTypeId);
        });
        modelBuilder.Entity<AdminUser>().ToTable("admin_users");

        // Column names are the property names in snake_case: PriceMinor becomes price_minor.
        foreach (var property in modelBuilder.Model.GetEntityTypes().SelectMany(entity => entity.GetProperties()))
        {
            property.SetColumnName(JsonNamingPolicy.SnakeCaseLower.ConvertName(property.Name));
        }
    }
}
