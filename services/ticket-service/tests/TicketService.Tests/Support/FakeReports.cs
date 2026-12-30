using System.Net;
using System.Text;
using System.Text.Json;

namespace TicketService.Tests;

/// <summary>Stands in for the network between this service and the reports of the other two.</summary>
public sealed class FakeReports : HttpMessageHandler
{
    private readonly Dictionary<string, Func<HttpResponseMessage>> _answers = [];

    public List<HttpRequestMessage> Requests { get; } = [];

    public void Answer(string path, object data, object? meta = null) => _answers[path] = () =>
        Json(JsonSerializer.Serialize(new { success = true, data, error = (object?)null, meta }));

    public void AnswerRaw(string path, HttpStatusCode status, string body) =>
        _answers[path] = () => Json(body, status);

    // A handler shared by several clients must outlive each of them.
    protected override void Dispose(bool disposing)
    {
    }

    protected override Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Requests.Add(request);
        return _answers.TryGetValue(request.RequestUri!.AbsolutePath, out var answer)
            ? Task.FromResult(answer())
            : throw new HttpRequestException("refused");
    }

    private static HttpResponseMessage Json(string body, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
}
