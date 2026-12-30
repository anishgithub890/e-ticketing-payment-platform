import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { saveCheckoutToken } from "../../../src/common/session-store";
import { downloadTickets } from "../../../src/confirmation/tickets/ticket-pdf";
import { fakeApi, inTurn, noAnswer, ok, order, ORDER_ID, orderTickets, paidByCard, refused, ROUTES, TOKEN } from "../../support/fake-api";
import { renderApp } from "../../support/render-app";

vi.mock("../../../src/confirmation/tickets/ticket-pdf", () => ({ downloadTickets: vi.fn() }));

const paid = {
  [ROUTES.order]: () => ok(order({ status: "PAID" })),
  [ROUTES.payment]: () => ok(paidByCard()),
};

function open() {
  saveCheckoutToken(ORDER_ID, TOKEN);
  return renderApp(`/confirmation/${ORDER_ID}`);
}

const savedFiles = () =>
  vi.mocked(downloadTickets).mock.calls.map(([passes, name]) => [passes.map((pass) => pass.ticketNo), name]);

beforeEach(() => {
  vi.mocked(downloadTickets).mockReset();
});

test("shows every ticket with its own facts and its own code", async () => {
  const calls = fakeApi({ ...paid, [ROUTES.orderTickets]: () => ok(orderTickets()) });
  open();

  const vip = await screen.findByRole("article", { name: "VIP, Ticket 3 of 3" });

  expect(screen.getAllByRole("article", { name: /^(Gold|VIP), / })).toHaveLength(3);
  expect(vip.textContent).toMatch(/AED\s500\.00/);
  for (const text of [ORDER_ID, "TXN-TEST1", "30 Dec 2026", "Valid", "TKT-000000000003"]) {
    expect(vip.textContent).toContain(text);
  }
  expect(within(vip).getByTitle("Admission code of ticket TKT-000000000003")).toBeDefined();
  const drawn = [...document.querySelectorAll("article svg path:last-of-type")].map((path) => path.getAttribute("d"));
  expect(new Set(drawn).size).toBe(3);
  expect(calls.find(({ route }) => route === ROUTES.orderTickets)?.headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
});

test("waits while the order is not confirmed yet and while its tickets are being issued", async () => {
  const calls = fakeApi({
    ...paid,
    [ROUTES.order]: inTurn(() => ok(order()), paid[ROUTES.order]),
    [ROUTES.orderTickets]: inTurn(() => ok(orderTickets({ tickets: [] })), () => ok(orderTickets())),
  });
  open();

  expect(await screen.findByText("Preparing your tickets…")).toBeDefined();
  expect(calls.some(({ route }) => route === ROUTES.orderTickets)).toBe(false);
  expect(await screen.findByRole("article", { name: "Gold, Ticket 1 of 3" }, { timeout: 4000 })).toBeDefined();
  expect(screen.queryByText("Preparing your tickets…")).toBeNull();
});

test("an order from before tickets stored a transaction shows the one of its payment", async () => {
  fakeApi({ ...paid, [ROUTES.orderTickets]: () => ok(orderTickets({ transactionNo: null })) });
  open();

  expect((await screen.findByRole("article", { name: "Gold, Ticket 1 of 3" })).textContent).toContain("TXN-TEST1");
});

test("the receipt stays when tickets cannot be loaded, and trying again loads them", async () => {
  fakeApi({ ...paid, [ROUTES.orderTickets]: inTurn(noAnswer, noAnswer, noAnswer, () => ok(orderTickets())) });
  const { user } = open();

  await user.click(await screen.findByRole("button", { name: "Try again" }));

  expect(await screen.findByRole("article", { name: "Gold, Ticket 1 of 3" })).toBeDefined();
  expect(screen.getByRole("article", { name: "Receipt" })).toBeDefined();
});

test("keeps waiting while an update runs and the previous version does not know tickets yet", async () => {
  fakeApi({ ...paid, [ROUTES.orderTickets]: inTurn(() => refused(404, "NOT_FOUND"), () => ok(orderTickets())) });
  open();

  expect(await screen.findByText("Preparing your tickets…")).toBeDefined();
  expect(await screen.findByRole("article", { name: "Gold, Ticket 1 of 3" }, { timeout: 4000 })).toBeDefined();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("does not wait for an order that does not exist", async () => {
  fakeApi({ ...paid, [ROUTES.orderTickets]: () => refused(404, "ORDER_NOT_FOUND") });
  open();

  expect(await screen.findByRole("button", { name: "Try again" })).toBeDefined();
});

test("downloads one ticket or all of them", async () => {
  fakeApi({ ...paid, [ROUTES.orderTickets]: () => ok(orderTickets()) });
  const { user } = open();

  await user.click(await screen.findByRole("button", { name: "Download PDF of ticket TKT-000000000002" }));
  await waitFor(() => { expect(savedFiles()).toHaveLength(1); });
  await user.click(screen.getByRole("button", { name: "Download all tickets" }));
  await waitFor(() => { expect(savedFiles()).toHaveLength(2); });

  expect(savedFiles()).toEqual([
    [["TKT-000000000002"], "TKT-000000000002.pdf"],
    [["TKT-000000000001", "TKT-000000000002", "TKT-000000000003"], `tickets-${ORDER_ID}.pdf`],
  ]);
});

test("says so when a PDF cannot be created", async () => {
  vi.mocked(downloadTickets).mockImplementation(() => { throw new Error("no"); });
  fakeApi({ ...paid, [ROUTES.orderTickets]: () => ok(orderTickets()) });
  const { user } = open();

  await user.click(await screen.findByRole("button", { name: "Download all tickets" }));

  expect((await screen.findByRole("alert")).textContent).toContain("The PDF could not be created");
});

test("prints the tickets", async () => {
  const print = vi.fn();
  vi.stubGlobal("print", print);
  fakeApi({ ...paid, [ROUTES.orderTickets]: () => ok(orderTickets()) });
  const { user } = open();

  await user.click(await screen.findByRole("button", { name: "Print tickets" }));

  expect(print).toHaveBeenCalledOnce();
});
