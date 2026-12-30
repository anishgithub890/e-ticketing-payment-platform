using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using TicketService.Common;
using TicketService.Data;
using TicketService.Tickets;

namespace TicketService.Orders;

public static class OrderEndpoints
{
    private const string BearerPrefix = "Bearer ";

    public static void MapOrderEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost("/api/orders", CreateAsync)
            .RequireRateLimiting(RateLimits.Orders)
            .WithName("CreateOrder")
            .WithSummary("Prices the tickets and holds them for 10 minutes. Needs a UUID in Idempotency-Key.")
            .WithErrors(400, 409, 422, 429, 503);
        app.MapGet("/api/orders/{orderId:guid}", GetAsync)
            .WithName("GetOrder")
            .WithSummary("Returns an order. Needs its checkout token as a bearer token.")
            .WithErrors(401, 404);
        app.MapGet("/api/orders/{orderId:guid}/tickets", GetTicketsAsync)
            .WithName("GetOrderTickets")
            .WithSummary("Returns the admission tickets of a paid order. Needs its checkout token as a bearer token.")
            .WithErrors(401, 404, 409);
        app.MapPost("/api/orders/{orderId:guid}/payment", StartPaymentAsync)
            .WithName("StartPayment")
            .WithSummary("Registers the payment for an order. Repeating it returns the same payment.")
            .WithErrors(401, 404, 409, 503);
        app.MapPost("/internal/payment-events", ReceivePaymentEventAsync)
            .WithName("ReceivePaymentEvent")
            .WithSummary("Called by the Payment Service only, with its client ID and secret.")
            .WithErrors(400, 401, 404, 409, 422);
    }

    private static async Task<Results<Created<ApiResponse<OrderResponse>>, Ok<ApiResponse<OrderResponse>>>> CreateAsync(
        CreateOrderRequest request,
        [FromHeader(Name = "Idempotency-Key")] string? idempotencyKey,
        OrderCreation creation,
        OrderCheckout checkout,
        TimeProvider time,
        HttpResponse response,
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParseExact(idempotencyKey, "D", out var key))
        {
            throw new ApiException(StatusCodes.Status400BadRequest, "IDEMPOTENCY_KEY_REQUIRED",
                "The Idempotency-Key header must contain a UUID.");
        }

        var created = await creation.CreateAsync(request, key, cancellationToken);
        PreventCaching(response);
        var body = ApiResponse.Ok(ToResponse(created.Order, checkout, time, created.CheckoutToken));
        return created.IsReplay
            ? TypedResults.Ok(body)
            : TypedResults.Created($"/api/orders/{created.Order.Id}", body);
    }

    private static async Task<Ok<ApiResponse<OrderResponse>>> GetAsync(
        Guid orderId,
        OrderCheckout checkout,
        TimeProvider time,
        HttpContext context,
        CancellationToken cancellationToken)
    {
        var order = await checkout.GetAsync(orderId, ReadToken(context.Request), cancellationToken);
        PreventCaching(context.Response);
        return TypedResults.Ok(ApiResponse.Ok(ToResponse(order, checkout, time, token: null)));
    }

    private static async Task<Ok<ApiResponse<OrderTicketsResponse>>> GetTicketsAsync(
        Guid orderId, OrderTickets tickets, HttpContext context, CancellationToken cancellationToken)
    {
        var result = await tickets.GetAsync(orderId, ReadToken(context.Request), cancellationToken);
        PreventCaching(context.Response);
        return TypedResults.Ok(ApiResponse.Ok(result));
    }

    private static async Task<Ok<ApiResponse<OrderPaymentResponse>>> StartPaymentAsync(
        Guid orderId, OrderCheckout checkout, HttpRequest request, CancellationToken cancellationToken)
    {
        var paymentId = await checkout.StartPaymentAsync(orderId, ReadToken(request), cancellationToken);
        return TypedResults.Ok(ApiResponse.Ok(new OrderPaymentResponse(paymentId)));
    }

    private static async Task<Ok<ApiResponse<PaymentEventResult>>> ReceivePaymentEventAsync(
        PaymentEvent paymentEvent, PaymentEventReceiver receiver, CancellationToken cancellationToken) =>
        TypedResults.Ok(ApiResponse.Ok(await receiver.ApplyAsync(paymentEvent, cancellationToken)));

    private static string ReadToken(HttpRequest request)
    {
        var header = request.Headers.Authorization.ToString();
        return header.StartsWith(BearerPrefix, StringComparison.OrdinalIgnoreCase)
            ? header[BearerPrefix.Length..].Trim()
            : throw ApiException.Unauthorized("CHECKOUT_TOKEN_REQUIRED", "A checkout token is required.");
    }

    private static void PreventCaching(HttpResponse response) => response.Headers.CacheControl = "no-store";

    private static OrderResponse ToResponse(Order order, OrderCheckout checkout, TimeProvider time, string? token) =>
        new(
            order.Id,
            order.Status,
            checkout.CanPay(order),
            [.. order.Items.OrderBy(item => item.TicketTypeId).Select(item => new OrderItemResponse(
                item.TicketType!.Code, item.TicketType.Name, item.Quantity, item.UnitPriceMinor))],
            order.TotalMinor,
            order.Currency,
            order.ExpiresAt,
            time.GetUtcNow(),
            order.PaymentId,
            token);
}
