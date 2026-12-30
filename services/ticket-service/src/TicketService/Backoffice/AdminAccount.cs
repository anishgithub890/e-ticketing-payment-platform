using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using TicketService.Data;

namespace TicketService.Backoffice;

public sealed class BackofficeOptions
{
    public const string Section = "Backoffice";
    public const int MinimumPasswordLength = 12;

    public string AdminUsername { get; init; } = "";

    public string AdminPassword { get; init; } = "";

    public bool IsComplete() => AdminUsername.Trim().Length > 0 && AdminPassword.Length >= MinimumPasswordLength;
}

/// <summary>The one administrator. Its name and password come from configuration, and only a hash is stored.</summary>
public sealed class AdminAccount(TicketDbContext database, TimeProvider time)
{
    private static readonly PasswordHasher<AdminUser> Hasher = new();

    // Checked for unknown names, so the answer takes as long as for a known one.
    private static readonly string UnknownUserHash = Hasher.HashPassword(null!, Guid.NewGuid().ToString());

    /// <summary>Makes the stored administrator match the configuration. An earlier one can no longer sign in.</summary>
    public async Task ApplyAsync(BackofficeOptions options, CancellationToken cancellationToken)
    {
        var username = options.AdminUsername.Trim();
        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        await database.AdminUsers.Where(user => user.Username != username).ExecuteDeleteAsync(cancellationToken);
        var current = await database.AdminUsers.AsNoTracking().SingleOrDefaultAsync(cancellationToken);
        if (current is null)
        {
            database.AdminUsers.Add(new AdminUser
            {
                Id = Guid.CreateVersion7(),
                Username = username,
                PasswordHash = Hasher.HashPassword(null!, options.AdminPassword),
                CreatedAt = time.GetUtcNow(),
            });
            await database.SaveChangesAsync(cancellationToken);
        }
        else if (!Matches(current.PasswordHash, options.AdminPassword))
        {
            var hash = Hasher.HashPassword(null!, options.AdminPassword);
            await database.AdminUsers.ExecuteUpdateAsync(
                set => set.SetProperty(user => user.PasswordHash, hash), cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
    }

    /// <summary>Returns the stored name, or null when the name or password is wrong.</summary>
    public async Task<string?> VerifyAsync(string username, string password, CancellationToken cancellationToken)
    {
        var user = await database.AdminUsers.AsNoTracking()
            .SingleOrDefaultAsync(row => row.Username == username, cancellationToken);
        return Matches(user?.PasswordHash ?? UnknownUserHash, password) ? user?.Username : null;
    }

    private static bool Matches(string hash, string password) =>
        Hasher.VerifyHashedPassword(null!, hash, password) != PasswordVerificationResult.Failed;
}

/// <summary>Runs once at startup, and tries again while the database is not reachable yet.</summary>
public sealed partial class AdminAccountSetup(
    IServiceScopeFactory scopes, Microsoft.Extensions.Options.IOptions<BackofficeOptions> options,
    ILogger<AdminAccountSetup> logger) : BackgroundService
{
    private static readonly TimeSpan RetryDelay = TimeSpan.FromSeconds(3);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<AdminAccount>().ApplyAsync(options.Value, stoppingToken);
                LogReady(logger);
                return;
            }
            catch (Exception exception) when (!stoppingToken.IsCancellationRequested)
            {
                LogWillRetry(logger, exception);
                await Task.Delay(RetryDelay, stoppingToken);
            }
        }
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "The administrator account is ready")]
    private static partial void LogReady(ILogger logger);

    [LoggerMessage(Level = LogLevel.Warning, Message = "The administrator account could not be set up and will be retried")]
    private static partial void LogWillRetry(ILogger logger, Exception exception);
}
