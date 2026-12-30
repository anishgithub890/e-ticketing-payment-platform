using Microsoft.Extensions.Options;

namespace TicketService.Common;

public static class RequiredSettings
{
    /// <summary>Checks settings before anything starts. The error names the section, never a value.</summary>
    public static void AddRequiredSettings<T>(
        this WebApplicationBuilder builder, string section, Func<T, bool> isValid, string requirement)
        where T : class, new()
    {
        var settings = builder.Configuration.GetSection(section).Get<T>() ?? new T();
        if (!isValid(settings))
        {
            throw new InvalidOperationException($"{section} {requirement}.");
        }

        builder.Services.AddSingleton(Options.Create(settings));
    }
}
