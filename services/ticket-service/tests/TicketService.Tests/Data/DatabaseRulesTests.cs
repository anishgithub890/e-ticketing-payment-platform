using Npgsql;
using Xunit;

namespace TicketService.Tests;

/// <summary>Rules that must hold even if the application code is wrong.</summary>
public sealed class DatabaseRulesTests(TestDatabase database) : DatabaseTest(database)
{
    [Theory]
    [InlineData("UPDATE ticket_inventory SET reserved = 160, sold = 41", PostgresErrorCodes.CheckViolation)]
    [InlineData("UPDATE ticket_inventory SET reserved = -1", PostgresErrorCodes.CheckViolation)]
    [InlineData("UPDATE ticket_inventory SET quota = 1000", PostgresErrorCodes.InsufficientPrivilege)]
    [InlineData("UPDATE ticket_types SET price_minor = 1", PostgresErrorCodes.InsufficientPrivilege)]
    [InlineData("UPDATE orders SET total_minor = 1", PostgresErrorCodes.InsufficientPrivilege)]
    [InlineData("UPDATE orders SET expires_at = now()", PostgresErrorCodes.InsufficientPrivilege)]
    [InlineData("UPDATE order_items SET quantity = 1", PostgresErrorCodes.InsufficientPrivilege)]
    [InlineData("UPDATE payment_events SET amount_minor = 1", PostgresErrorCodes.InsufficientPrivilege)]
    [InlineData("UPDATE issued_tickets SET status = 'VALID'", PostgresErrorCodes.InsufficientPrivilege)]
    [InlineData("DELETE FROM issued_tickets", PostgresErrorCodes.InsufficientPrivilege)]
    [InlineData("DELETE FROM payment_events", PostgresErrorCodes.InsufficientPrivilege)]
    [InlineData("DELETE FROM orders", PostgresErrorCodes.InsufficientPrivilege)]
    [InlineData("UPDATE orders SET status = 'PAID'", PostgresErrorCodes.CheckViolation)]
    [InlineData("UPDATE orders SET status = 'PAID', paid_at = now()", PostgresErrorCodes.CheckViolation)]
    [InlineData("UPDATE orders SET status = 'LOST'", PostgresErrorCodes.CheckViolation)]
    public async Task The_app_login_cannot_break_the_rules(string sql, string expectedError)
    {
        await App.CreateOrderAsync("GOLD", 2);

        var exception = await Assert.ThrowsAsync<PostgresException>(() => Database.ExecuteAsAppAsync(sql));

        Assert.Equal(expectedError, exception.SqlState);
    }
}
