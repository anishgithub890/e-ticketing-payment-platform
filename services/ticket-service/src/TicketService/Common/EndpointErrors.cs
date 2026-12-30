namespace TicketService.Common;

public static class EndpointErrors
{
    /// <summary>Lists the error statuses in the API description.</summary>
    public static void WithErrors(this RouteHandlerBuilder route, params int[] statuses)
    {
        foreach (var status in statuses)
        {
            route.Produces<ApiResponse<object>>(status);
        }
    }
}
