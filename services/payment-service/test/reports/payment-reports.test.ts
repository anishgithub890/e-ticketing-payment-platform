import { expect, test } from "vitest";
import { CARD, changeHistory, dataOf, useTestApp } from "../support/test-app.js";

const { context, owner } = useTestApp();
const pay = async (amountMinor: number) => context.app.confirm(await context.app.register({ amountMinor }), CARD);

test("transactions are listed newest first, in pages", async () => {
  await pay(100);
  await pay(200);
  await pay(300);

  const first = await context.app.internal("GET", "/transactions?limit=2");
  const second = await context.app.internal("GET", "/transactions?limit=2&page=2");

  const amounts = [first, second].map((response) =>
    dataOf<{ amountMinor: number }[]>(response).map((row) => row.amountMinor));
  expect(amounts).toEqual([[300, 200], [100]]);
  expect(first.json()).toMatchObject({ meta: { total: 3, page: 1, limit: 2 } });
});

test.each(["page=0", "limit=101", "limit=x", "other=1"])("%s is refused", async (query) => {
  expect((await context.app.internal("GET", `/transactions?${query}`)).statusCode).toBe(400);
});

test("the summary counts up to the cutoff and reports waiting events", async () => {
  await pay(100);
  await changeHistory(owner, "UPDATE transactions SET completed_at = '2026-01-01T00:00:00Z'");
  await pay(200);
  await owner.query("UPDATE outbox_events SET delivered_at = now() WHERE destination = 'ticket'");

  const at = async (before: string) =>
    dataOf<Record<string, number>>(await context.app.internal("GET", `/summary?before=${before}`));

  expect(await at("2026-01-01T00:00:00Z")).toMatchObject({ transactionCount: 1, totalMinor: 100, undeliveredEvents: 2 });
  expect(await at("2999-01-01T00:00:00Z")).toMatchObject({ transactionCount: 2, totalMinor: 300 });
  expect((await at("2025-01-01T00:00:00Z"))["oldestUndeliveredSeconds"]).toBeGreaterThan(0);
});
