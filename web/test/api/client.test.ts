import { expect, test } from "vitest";
import { ApiFailure, isUnanswered, request } from "../../src/api/client";
import { fakeApi, noAnswer, ok, refused } from "../support/fake-api";

const failureOf = async (path: string): Promise<unknown> => request(path).catch((error: unknown) => error);

test("returns the data and sends the token, key and body", async () => {
  const calls = fakeApi({ "POST /x": () => ok({ id: 1 }) });

  const data = await request("/x", { method: "POST", token: "t", idempotencyKey: "k", body: { a: 1 } });

  expect(data).toEqual({ id: 1 });
  expect(calls[0]?.headers.get("authorization")).toBe("Bearer t");
  expect(calls[0]?.headers.get("idempotency-key")).toBe("k");
  expect(calls[0]?.body).toEqual({ a: 1 });
});

test("a refusal keeps its code, message and details, and is a definite answer", async () => {
  fakeApi({ "GET /x": () => refused(409, "SOLD", "Sold out", ["Gold: 0 left"]) });

  const failure = await failureOf("/x");

  expect(failure).toMatchObject({ status: 409, code: "SOLD", message: "Sold out", details: ["Gold: 0 left"] });
  expect(isUnanswered(failure)).toBe(false);
});

test.each([
  ["no connection", noAnswer],
  ["a server error", () => refused(503, "SERVICE_BUSY")],
  ["a proxy's error page", () => new Response("<html>Bad gateway</html>", { status: 502 })],
  ["an answer that was cut off", () => new Response('{"success":tr', { status: 200 })],
  ["JSON in another shape", () => Response.json({ hello: "world" })],
])("%s leaves the result unknown", async (_name, answer) => {
  fakeApi({ "GET /x": answer });

  const failure = await failureOf("/x");

  expect(failure).toBeInstanceOf(ApiFailure);
  expect(isUnanswered(failure)).toBe(true);
});
