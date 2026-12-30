using System.Net;
using System.Text.Json;
using TicketService.Backoffice;
using Xunit;

namespace TicketService.Tests.Backoffice;

public sealed class BackofficeReportTests(TestDatabase database) : DatabaseTest(database)
{
    private const string Transactions = "/internal/transactions";
    private const string Summary = "/internal/summary";
    private const string Journals = "/internal/journal-entries";
    private const string Balance = "/internal/trial-balance";

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private async Task<JsonElement> GetAsync(string path)
    {
        var response = await App.Client.GetAsync($"/api/backoffice/{path}", Token);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return JsonDocument.Parse(await response.Content.ReadAsStringAsync(Token)).RootElement.Clone();
    }

    private async Task SignInAsync()
    {
        await App.SetUpAdminAsync();
        (await App.SignInAsync()).EnsureSuccessStatusCode();
    }

    private void AnswerReports(long count, long total, long undelivered = 0, bool isBalanced = true)
    {
        App.Reports.Answer(Summary, new
        {
            transactionCount = count,
            totalMinor = total,
            undeliveredEvents = undelivered,
            oldestUndeliveredSeconds = undelivered > 0 ? 40 : (int?)null,
        });
        App.Reports.Answer(Balance, new
        {
            journalCount = count,
            isBalanced,
            accounts = new[] { new { code = "1010", balanceMinor = 1L }, new { code = "4000", balanceMinor = total } },
        });
    }

    private async Task PayAnOrderAsync()
    {
        var order = await App.CreateOrderAsync("GOLD", 2);
        (await App.SendEventAsync(TestApp.EventFor(order, Guid.NewGuid()))).EnsureSuccessStatusCode();
        App.Time.Advance(TimeSpan.FromMinutes(1));
    }

    [Fact]
    public async Task Inventory_shows_held_sold_and_available_tickets()
    {
        await SignInAsync();
        await PayAnOrderAsync();
        await App.CreateOrderAsync("GOLD", 3);

        var gold = (await GetAsync("inventory")).GetProperty("data")[0];

        Assert.Equal(
            """{"code":"GOLD","name":"Gold","quota":200,"reserved":3,"sold":2,"available":195}""", gold.GetRawText());
    }

    [Fact]
    public async Task Transactions_are_passed_on_with_their_page()
    {
        await SignInAsync();
        var id = Guid.NewGuid();
        App.Reports.Answer(
            Transactions,
            new[]
            {
                new
                {
                    transactionId = id, transactionNo = "TXN-1", paymentId = id, orderId = id, paymentReference = "CARD-1",
                    method = "CARD", amountMinor = 20000, currency = "AED", completedAt = "2026-12-30T12:00:00.123Z",
                },
            },
            new { total = 41, page = 3, limit = 20 });

        var body = await GetAsync("transactions?page=3&limit=20");

        Assert.Equal("""{"total":41,"page":3,"limit":20}""", body.GetProperty("meta").GetRawText());
        Assert.Equal("CARD-1", body.GetProperty("data")[0].GetProperty("paymentReference").GetString());
        var sent = Assert.Single(App.Reports.Requests);
        Assert.Equal("?page=3&limit=20", sent.RequestUri!.Query);
        Assert.Equal("ticket-service", sent.Headers.GetValues("X-Client-Id").Single());
        Assert.True(sent.Headers.Contains("X-Client-Secret") && sent.Headers.Contains("X-Correlation-Id"));
    }

    [Fact]
    public async Task Journals_are_passed_on_with_their_lines()
    {
        await SignInAsync();
        var id = Guid.NewGuid();
        App.Reports.Answer(
            Journals,
            new[]
            {
                new
                {
                    journalId = id, eventId = id, eventType = "payment.succeeded", transactionId = id, transactionNo = "TXN-1",
                    orderId = id, description = "Ticket sale", amountMinor = 1, currency = "AED",
                    occurredAt = "2026-12-30T12:00:00Z", postedAt = "2026-12-30T12:00:01Z",
                    lines = new[] { new { accountCode = "1010", accountName = "Clearing", direction = "DEBIT", amountMinor = 1 } },
                },
            },
            new { total = 1, page = 1, limit = 20 });

        var journal = (await GetAsync("journal-entries")).GetProperty("data")[0];

        Assert.Equal("1010", journal.GetProperty("lines")[0].GetProperty("accountCode").GetString());
    }

    [Theory]
    [InlineData("page=0")]
    [InlineData("limit=101")]
    [InlineData("page=x")]
    public async Task Invalid_pages_are_refused(string query)
    {
        await SignInAsync();

        var response = await App.Client.GetAsync($"/api/backoffice/transactions?{query}", Token);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Empty(App.Reports.Requests);
    }

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError, "{}")]
    [InlineData(HttpStatusCode.OK, "<html>")]
    [InlineData(HttpStatusCode.OK, """{"success":true,"data":null,"error":null,"meta":null}""")]
    [InlineData(HttpStatusCode.Unauthorized, "{}")]
    [InlineData(null, "")]
    public async Task A_service_that_does_not_answer_usefully_gives_503(HttpStatusCode? status, string body)
    {
        await SignInAsync();
        if (status is { } answered)
        {
            App.Reports.AnswerRaw(Transactions, answered, body);
        }

        var response = await App.Client.GetAsync("/api/backoffice/transactions", Token);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("REPORT_UNAVAILABLE", await TestApp.ErrorCodeAsync(response));
    }

    [Fact]
    public async Task Reconciliation_matches_when_all_three_agree()
    {
        await SignInAsync();
        await PayAnOrderAsync();
        AnswerReports(count: 1, total: 20000);

        var data = (await GetAsync("reconciliation")).GetProperty("data");

        Assert.Equal("MATCHED", data.GetProperty("status").GetString());
        Assert.Equal("""{"count":1,"totalMinor":20000}""", data.GetProperty("orders").GetRawText());
        var cutoffs = App.Reports.Requests.Select(request => request.RequestUri!.Query).Distinct();
        Assert.Matches(@"^\?before=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$", Assert.Single(cutoffs));
    }

    [Fact]
    public async Task Reconciliation_still_shows_what_it_knows_when_a_service_is_down()
    {
        await SignInAsync();
        await PayAnOrderAsync();
        AnswerReports(count: 1, total: 20000);
        App.Reports.AnswerRaw(Balance, HttpStatusCode.BadGateway, "");

        var data = (await GetAsync("reconciliation")).GetProperty("data");

        Assert.Equal("UNAVAILABLE", data.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, data.GetProperty("ledger").ValueKind);
        Assert.Equal(1, data.GetProperty("transactions").GetProperty("count").GetInt32());
    }

    [Fact]
    public async Task A_payment_from_the_last_seconds_is_not_counted_yet()
    {
        await SignInAsync();
        var order = await App.CreateOrderAsync("GOLD", 1);
        await App.SendEventAsync(TestApp.EventFor(order, Guid.NewGuid()));
        AnswerReports(count: 0, total: 0);

        var data = (await GetAsync("reconciliation")).GetProperty("data");

        Assert.Equal("MATCHED", data.GetProperty("status").GetString());
        Assert.Equal(0, data.GetProperty("orders").GetProperty("count").GetInt32());
    }

    [Theory]
    [InlineData(2, 200, 2, 200, true, null, "MATCHED")]
    [InlineData(2, 200, 1, 100, true, 40L, "IN_PROGRESS")]
    [InlineData(2, 200, 1, 100, true, 301L, "MISMATCH")]
    [InlineData(2, 200, 1, 100, true, null, "MISMATCH")]
    [InlineData(2, 200, 2, 199, true, null, "MISMATCH")]
    [InlineData(1, 100, 1, 100, false, 40L, "MISMATCH")]
    public void Status_depends_on_totals_and_the_oldest_undelivered_event(
        long transactions, long transactionTotal, long journals, long revenue, bool isBalanced, long? oldestUndelivered, string expected)
    {
        var status = Reconciliation.StatusOf(
            new CountAndTotal(transactions, transactionTotal), new CountAndTotal(transactions, transactionTotal),
            new CountAndTotal(journals, revenue), isBalanced, oldestUndelivered);

        Assert.Equal(expected, status);
    }
}
