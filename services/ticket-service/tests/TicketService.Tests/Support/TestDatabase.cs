using DotNet.Testcontainers.Builders;
using Npgsql;
using Testcontainers.PostgreSql;
using Xunit;

[assembly: AssemblyFixture(typeof(TicketService.Tests.TestDatabase))]

namespace TicketService.Tests;

// All tests share this database, so xunit.runner.json makes them run one after another.
/// <summary>A real PostgreSQL prepared by the same init script and migrations as every other environment.</summary>
public sealed class TestDatabase : IAsyncLifetime
{
    private const string Password = "test-password";

    private static readonly string RepositoryRoot = FindRepositoryRoot();

    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder("postgres:18.7-alpine")
        .WithUsername("postgres")
        .WithPassword(Password)
        .WithDatabase("postgres")
        .WithEnvironment(new Dictionary<string, string>
        {
            ["TICKET_OWNER_PASSWORD"] = Password,
            ["TICKET_APP_PASSWORD"] = Password,
            ["PAYMENT_OWNER_PASSWORD"] = Password,
            ["PAYMENT_APP_PASSWORD"] = Password,
            ["LEDGER_OWNER_PASSWORD"] = Password,
            ["LEDGER_APP_PASSWORD"] = Password,
        })
        .WithResourceMapping(
            File.ReadAllBytes(Path.Combine(RepositoryRoot, "deploy/k8s/database/init.sh")),
            FilePath.Of("/docker-entrypoint-initdb.d/init.sh"))
        .Build();

    public string AppConnectionString => ConnectionStringFor("ticket_app");

    public async ValueTask InitializeAsync()
    {
        await _container.StartAsync();
        var migrations = Path.Combine(RepositoryRoot, "services/ticket-service/db/migrations");
        foreach (var file in Directory.GetFiles(migrations, "*.sql").Order(StringComparer.Ordinal))
        {
            var sql = await File.ReadAllTextAsync(file);
            await ExecuteAsync("ticket_owner", sql.Split("-- migrate:down")[0]);
        }
    }

    public ValueTask DisposeAsync() => _container.DisposeAsync();

    public Task ResetAsync() => ExecuteAsync(
        "ticket_owner",
        "ALTER TABLE payment_events DISABLE TRIGGER payment_events_append_only; "
        + "ALTER TABLE issued_tickets DISABLE TRIGGER issued_tickets_append_only; "
        + "TRUNCATE issued_tickets, payment_events, order_items, orders, admin_users; "
        + "ALTER TABLE payment_events ENABLE TRIGGER payment_events_append_only; "
        + "ALTER TABLE issued_tickets ENABLE TRIGGER issued_tickets_append_only; "
        + "UPDATE ticket_inventory SET quota = 100, reserved = 0, sold = 0");

    public Task ExecuteAsOwnerAsync(string sql) => ExecuteAsync("ticket_owner", sql);

    public Task ExecuteAsAppAsync(string sql) => ExecuteAsync("ticket_app", sql);

    public async Task<(int Reserved, int Sold)> StockAsync(string code)
    {
        await using var source = NpgsqlDataSource.Create(AppConnectionString);
        await using var command = source.CreateCommand(
            "SELECT reserved, sold FROM ticket_inventory JOIN ticket_types ON id = ticket_type_id WHERE code = $1");
        command.Parameters.AddWithValue(code);
        await using var reader = await command.ExecuteReaderAsync();
        await reader.ReadAsync();
        return (reader.GetInt32(0), reader.GetInt32(1));
    }

    public async Task<T> ScalarAsync<T>(string sql)
    {
        await using var source = NpgsqlDataSource.Create(AppConnectionString);
        await using var command = source.CreateCommand(sql);
        return (T)(await command.ExecuteScalarAsync())!;
    }

    private async Task ExecuteAsync(string login, string sql)
    {
        await using var source = NpgsqlDataSource.Create(ConnectionStringFor(login));
        await using var command = source.CreateCommand(sql);
        await command.ExecuteNonQueryAsync();
    }

    private string ConnectionStringFor(string login) => new NpgsqlConnectionStringBuilder(
        _container.GetConnectionString())
    {
        Database = "ticket_db",
        Username = login,
        Password = Password,
        MaxPoolSize = 10,
        Timeout = 5,
        GssEncryptionMode = GssEncryptionMode.Disable,
    }.ConnectionString;

    private static string FindRepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "docker-compose.yml")))
        {
            directory = directory.Parent;
        }

        return directory?.FullName ?? throw new InvalidOperationException("Repository root not found.");
    }

    public static string PathInRepository(string relativePath) => Path.Combine(RepositoryRoot, relativePath);
}
