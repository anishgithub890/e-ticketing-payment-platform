namespace TicketService.Common;

public sealed record PageMeta(long Total, int Page, int Limit);

/// <summary>The shared response shape for lists that are read page by page.</summary>
public sealed record PagedResponse<T>(bool Success, IReadOnlyList<T>? Data, ApiError? Error, PageMeta? Meta);

public sealed record PageQuery
{
    public const int DefaultLimit = 20;
    private const int MaxLimit = 100;
    private const int MaxPage = 1_000_000;

    private PageQuery(int page, int limit) => (Page, Limit) = (page, limit);

    public int Page { get; }

    public int Limit { get; }

    public static PageQuery Create(int page, int limit) =>
        page is >= 1 and <= MaxPage && limit is >= 1 and <= MaxLimit
            ? new PageQuery(page, limit)
            : throw new ApiException(
                StatusCodes.Status400BadRequest, "INVALID_REQUEST", $"Use a page from 1 and a limit from 1 to {MaxLimit}.");

    public override string ToString() => string.Create(
        System.Globalization.CultureInfo.InvariantCulture, $"page={Page}&limit={Limit}");
}
