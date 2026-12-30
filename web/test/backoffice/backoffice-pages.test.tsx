import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import type { Journal, Reconciliation, Transaction } from "../../src/api/backoffice";
import { fakeApi, inTurn, noAnswer, ok, ORDER_ID, page, refused } from "../support/fake-api";
import { renderApp } from "../support/render-app";

const SESSION = "GET /api/backoffice/session";
const SIGN_IN = "POST /api/backoffice/session";
const SIGN_OUT = "DELETE /api/backoffice/session";
const INVENTORY = "GET /api/backoffice/inventory";
const RECONCILIATION = "GET /api/backoffice/reconciliation";
const transactionsPage = (number: number) => `GET /api/backoffice/transactions?page=${String(number)}&limit=20`;
const JOURNALS = "GET /api/backoffice/journal-entries?page=1&limit=20";

const signedIn = () => ok({ username: "admin" });
const signedOut = () => refused(401, "SIGN_IN_REQUIRED", "Please sign in.");
const inventory = () => ok([{ code: "GOLD", name: "Gold", quota: 100, reserved: 3, sold: 21, available: 76 }]);

function reconciliation(changes: Partial<Reconciliation> = {}): Reconciliation {
  const all = { count: 2, totalMinor: 30000 };
  return {
    status: "MATCHED", cutoff: "2026-12-30T12:00:00Z", orders: all, transactions: all, ledger: all,
    isLedgerBalanced: true, undeliveredEvents: 0, oldestUndeliveredSeconds: null, ...changes,
  };
}

const transaction: Transaction = {
  transactionId: "t1", transactionNo: "TXN-TEST1", paymentId: "p1", orderId: ORDER_ID, paymentReference: "CARD-TEST1",
  method: "CARD", amountMinor: 20000, currency: "AED", completedAt: "2026-12-30T12:00:00Z",
};

const journal: Journal = {
  journalId: "j1", eventId: "e1", eventType: "payment.succeeded", transactionId: "t1", transactionNo: "TXN-TEST1",
  orderId: ORDER_ID, description: "Ticket sale", amountMinor: 20000, currency: "AED",
  occurredAt: "2026-12-30T12:00:00Z", postedAt: "2026-12-30T12:00:01Z",
  lines: [
    { accountCode: "1010", accountName: "Gateway clearing", direction: "DEBIT", amountMinor: 20000 },
    { accountCode: "4000", accountName: "Ticket revenue", direction: "CREDIT", amountMinor: 20000 },
  ],
};

const cellsOf = (row: HTMLElement | undefined) =>
  row ? within(row).getAllByRole("cell").map((cell) => cell.textContent.replace(/\s/g, " ")) : [];

test("signing in leads from the login page to the overview", async () => {
  const calls = fakeApi({
    [SESSION]: inTurn(signedOut, signedIn), [SIGN_IN]: signedIn, [INVENTORY]: inventory, [RECONCILIATION]: () => ok(reconciliation()),
  });
  const { user } = renderApp("/backoffice");

  await user.type(await screen.findByLabelText("Username"), "admin");
  await user.type(screen.getByLabelText("Password"), "a-test-password");
  await user.click(screen.getByRole("button", { name: "Sign in" }));

  const table = await screen.findByRole("table", { name: "Tickets by type" });
  expect(cellsOf(within(table).getAllByRole("row")[1])).toEqual(["Gold", "100", "3", "21", "76"]);
  expect(await screen.findByText("Yes. Orders, transactions and ledger match.")).toBeDefined();
  expect(calls.find((call) => call.route === SIGN_IN)?.body).toEqual({ username: "admin", password: "a-test-password" });
});

test("a refused sign-in explains why and clears only the password", async () => {
  fakeApi({ [SIGN_IN]: () => refused(401, "SIGN_IN_FAILED", "The username or password is wrong.") });
  const { user } = renderApp("/backoffice/login");

  await user.type(await screen.findByLabelText("Username"), "admin");
  await user.type(screen.getByLabelText("Password"), "wrong");
  await user.click(screen.getByRole("button", { name: "Sign in" }));

  expect(await screen.findByText("The username or password is wrong.")).toBeDefined();
  expect(screen.getByLabelText<HTMLInputElement>("Username").value).toBe("admin");
  expect(screen.getByLabelText<HTMLInputElement>("Password").value).toBe("");
});

test("signing out returns to the login page and forgets the reports", async () => {
  fakeApi({
    [SESSION]: signedIn, [SIGN_OUT]: () => ok({ signedOut: true }), [INVENTORY]: inventory,
    [RECONCILIATION]: () => ok(reconciliation()),
  });
  const { user, queryClient } = renderApp("/backoffice");

  await user.click(await screen.findByRole("button", { name: "Sign out" }));

  expect(await screen.findByRole("heading", { name: "Backoffice sign-in" })).toBeDefined();
  expect(queryClient.getQueryCache().findAll({ queryKey: ["backoffice"] })).toEqual([]);
});

test("a session that ends while a report is open leads to the login page", async () => {
  fakeApi({ [SESSION]: signedIn, [transactionsPage(1)]: signedOut });
  renderApp("/backoffice/transactions");

  expect(await screen.findByRole("heading", { name: "Backoffice sign-in" })).toBeDefined();
});

test("after a session has ended, signing in again opens the reports at once", async () => {
  const handlers = { [SESSION]: signedIn, [SIGN_IN]: signedIn, [RECONCILIATION]: () => ok(reconciliation()) };
  fakeApi({ ...handlers, [INVENTORY]: inTurn(inventory, signedOut, inventory) });
  const { user, queryClient } = renderApp("/backoffice");
  await screen.findByRole("table", { name: "Tickets by type" });

  void queryClient.invalidateQueries({ queryKey: ["backoffice", "inventory"] });
  await user.type(await screen.findByLabelText("Username"), "admin");
  await user.type(screen.getByLabelText("Password"), "a-test-password");
  await user.click(screen.getByRole("button", { name: "Sign in" }));

  expect(await screen.findByRole("table", { name: "Tickets by type" })).toBeDefined();
  expect(screen.queryByRole("heading", { name: "Backoffice sign-in" })).toBeNull();
});

test("transactions are shown page by page", async () => {
  fakeApi({
    [SESSION]: signedIn,
    [transactionsPage(1)]: () => page([transaction], { total: 21, page: 1, limit: 20 }),
    [transactionsPage(2)]: () => page([{ ...transaction, transactionNo: "TXN-TEST2" }], { total: 21, page: 2, limit: 20 }),
  });
  const { user, router } = renderApp("/backoffice/transactions");

  const table = await screen.findByRole("table", { name: "Transactions, newest first" });
  const cells = cellsOf(within(table).getAllByRole("row")[1]);
  expect(cells.slice(0, 4)).toEqual(["TXN-TEST1", "CARD-TEST1", "CARD", "AED 200.00"]);
  expect(cells[5]).toBe(ORDER_ID);

  await user.click(screen.getByRole("link", { name: "Older" }));

  expect(await screen.findByText("TXN-TEST2")).toBeDefined();
  expect(router.state.location.search).toBe("?page=2");
  expect(screen.queryByRole("link", { name: "Older" })).toBeNull();
  expect(screen.getByRole("link", { name: "Newer" })).toBeDefined();
});

test("an unusable page number in the address shows the first page", async () => {
  fakeApi({ [SESSION]: signedIn, [transactionsPage(1)]: () => page([], { total: 0, page: 1, limit: 20 }) });
  renderApp("/backoffice/transactions?page=-3");

  expect(await screen.findByText("No payments yet.")).toBeDefined();
  expect(screen.getByText("Page 1 of 1, 0 in total")).toBeDefined();
});

test("the ledger shows the debit and credit line of each journal", async () => {
  fakeApi({ [SESSION]: signedIn, [JOURNALS]: () => page([journal], { total: 1, page: 1, limit: 20 }) });
  renderApp("/backoffice/ledger");

  const table = await screen.findByRole("table", { name: "Journal entries, newest first" });
  const [, debit, credit] = within(table).getAllByRole("row").map((row) => row);

  expect(cellsOf(debit).slice(0, 4)).toEqual(["TXN-TEST1", "1010 Gateway clearing", "AED 200.00", ""]);
  expect(cellsOf(credit).slice(0, 4)).toEqual(["", "4000 Ticket revenue", "", "AED 200.00"]);
});

test("a report that fails can be tried again", async () => {
  fakeApi({
    [SESSION]: signedIn,
    [JOURNALS]: inTurn(noAnswer, noAnswer, noAnswer, noAnswer, () => page([journal], { total: 1, page: 1, limit: 20 })),
  });
  const { user } = renderApp("/backoffice/ledger");
  const retry = await screen.findByRole("button", { name: "Try again" });

  for (let attempt = 0; attempt < 4 && screen.queryByRole("table") === null; attempt += 1) {
    await user.click(screen.queryByRole("button", { name: "Try again" }) ?? retry);
  }

  expect(await screen.findByRole("table", { name: "Journal entries, newest first" })).toBeDefined();
});

test.each([
  [{ status: "IN_PROGRESS", undeliveredEvents: 2 }, "Not yet. Some payments are still being delivered", "2 deliveries are waiting."],
  [{ status: "MISMATCH" }, "No. The totals differ", "Payments from the last 30 seconds are left out."],
  [{ status: "UNAVAILABLE", ledger: null }, "Unknown. A service did not answer.", "Not available"],
])("reconciliation %o is explained", async (changes, message, detail) => {
  fakeApi({ [SESSION]: signedIn, [INVENTORY]: inventory, [RECONCILIATION]: () => ok(reconciliation(changes)) });
  renderApp("/backoffice");

  expect(await screen.findByText(message, { exact: false })).toBeDefined();
  expect(screen.getAllByText(detail, { exact: false }).length).toBeGreaterThan(0);
});
