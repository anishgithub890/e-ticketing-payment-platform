import { onlineManager } from "@tanstack/react-query";
import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { readCheckoutToken } from "../../src/common/session-store";
import { fakeApi, inTurn, noAnswer, ok, order, ORDER_ID, payment, refused, ROUTES, TICKETS, TOKEN } from "../support/fake-api";
import { renderApp } from "../support/render-app";

const created = () => ok(order({ checkoutToken: TOKEN }), 201);
const checkoutRoutes = { [ROUTES.order]: () => ok(order()), [ROUTES.payment]: () => ok(payment()) };
const addGold = () => screen.findByRole("button", { name: "Add one Gold ticket" });
const checkoutButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Go to checkout" });

test("shows each ticket with its price and what is left", async () => {
  fakeApi({ [ROUTES.tickets]: () => ok(TICKETS) });
  renderApp("/");

  const [gold, premium, vip] = await screen.findAllByRole("listitem");

  expect(gold?.textContent).toMatch(/Gold.*AED\s100\.00.*100 available/);
  expect(premium?.textContent).toContain("Only 3 left");
  expect(vip?.textContent).toContain("Sold out");
  expect(screen.getByRole("button", { name: "Add one VIP ticket" }).getAttribute("aria-disabled")).toBe("true");
  expect(checkoutButton().disabled).toBe(true);
});

test("adds up the order and stops at what is left and at ten", async () => {
  fakeApi({ [ROUTES.tickets]: () => ok(TICKETS) });
  const { user } = renderApp("/");
  const gold = await addGold();
  const premium = screen.getByRole<HTMLButtonElement>("button", { name: "Add one Premium ticket" });

  for (let click = 0; click < 12; click += 1) {
    await user.click(gold);
    await user.click(premium);
  }
  await user.click(screen.getByRole("button", { name: "Remove one Gold ticket" }));

  const summary = within(screen.getByRole("region", { name: "Your order" }));
  expect(summary.getByText("9 × Gold")).toBeDefined();
  expect(summary.getByText("3 × Premium")).toBeDefined();
  expect(summary.getByText(/1,500\.00/)).toBeDefined();
});

test("creates the order and opens its checkout", async () => {
  const calls = fakeApi({ [ROUTES.tickets]: () => ok(TICKETS), [ROUTES.createOrder]: created, ...checkoutRoutes });
  const { user, router } = renderApp("/");
  await user.click(await addGold());

  await user.click(checkoutButton());

  await screen.findByRole("heading", { name: "Checkout" });
  expect(router.state.location.pathname).toBe(`/checkout/${ORDER_ID}`);
  expect(readCheckoutToken(ORDER_ID)).toBe(TOKEN);
  expect(calls.find((call) => call.route === ROUTES.createOrder)?.body).toEqual({ items: [{ code: "GOLD", quantity: 1 }] });
});

test("sold out: explains it, keeps the selection and refreshes the stock", async () => {
  const calls = fakeApi({
    [ROUTES.tickets]: inTurn(() => ok(TICKETS), () => ok(TICKETS.map((ticket) => ({ ...ticket, available: 1 })))),
    [ROUTES.createOrder]: () => refused(409, "INSUFFICIENT_STOCK", "Only 1 Gold ticket is left."),
  });
  const { user } = renderApp("/");
  const gold = await addGold();
  await user.click(gold);
  await user.click(gold);

  await user.click(checkoutButton());

  expect((await screen.findByRole("alert")).textContent).toContain("Only 1 Gold ticket is left.");
  expect(screen.getByText("2 × Gold")).toBeDefined();
  expect(await screen.findAllByText("Only 1 left")).toHaveLength(3);
  expect(calls.filter((call) => call.route === ROUTES.tickets)).toHaveLength(2);
});

const keysSent = (calls: ReturnType<typeof fakeApi>) =>
  calls.filter((call) => call.route === ROUTES.createOrder).map((call) => call.headers.get("idempotency-key"));

test.each([
  ["no answer keeps", noAnswer, true],
  ["a server error keeps", () => refused(503, "SERVICE_BUSY"), true],
  ["a refusal replaces", () => refused(409, "CHECKOUT_SESSION_ENDED"), false],
])("%s the order key for the next try", async (_name, firstAnswer, isSameKey) => {
  const calls = fakeApi({
    [ROUTES.tickets]: () => ok(TICKETS),
    [ROUTES.createOrder]: inTurn(firstAnswer, created),
    ...checkoutRoutes,
  });
  const { user } = renderApp("/");
  await user.click(await addGold());
  await user.click(checkoutButton());
  await screen.findByRole("alert");

  await user.click(checkoutButton());

  await screen.findByRole("heading", { name: "Checkout" });
  const [first, second] = keysSent(calls);
  expect(first === second).toBe(isSameKey);
});

test("changing the selection uses a new key", async () => {
  const calls = fakeApi({ [ROUTES.tickets]: () => ok(TICKETS), [ROUTES.createOrder]: noAnswer });
  const { user } = renderApp("/");
  await user.click(await addGold());
  await user.click(checkoutButton());
  await screen.findByRole("alert");

  await user.click(await addGold());
  expect(screen.queryByRole("alert")).toBeNull();
  await user.click(checkoutButton());
  await screen.findByRole("alert");

  const [first, second] = keysSent(calls);
  expect(first).not.toBe(second);
});

test("when tickets cannot be loaded, trying again loads them", async () => {
  fakeApi({ [ROUTES.tickets]: inTurn(noAnswer, noAnswer, noAnswer, () => ok(TICKETS)) });
  const { user } = renderApp("/");

  await user.click(await screen.findByRole("button", { name: "Try again" }));

  expect(await addGold()).toBeDefined();
});

test("an empty shop says so", async () => {
  fakeApi({ [ROUTES.tickets]: () => ok([]) });
  renderApp("/");

  expect(await screen.findByText("No tickets are on sale right now.")).toBeDefined();
});

test("the selection cannot change while the order is being created", async () => {
  fakeApi({ [ROUTES.tickets]: () => ok(TICKETS), [ROUTES.createOrder]: () => new Promise(() => undefined) });
  const { user } = renderApp("/");
  await user.click(await addGold());
  await user.click(checkoutButton());

  await user.click(await addGold());

  expect(screen.getByText("1 × Gold")).toBeDefined();
  expect(screen.getByRole("button", { name: "Holding your tickets…" })).toBeDefined();
});

test("a quantity button keeps focus when its limit is reached", async () => {
  fakeApi({ [ROUTES.tickets]: () => ok(TICKETS) });
  const { user } = renderApp("/");
  await user.click(await addGold());
  const remove = screen.getByRole("button", { name: "Remove one Gold ticket" });

  await user.click(remove);
  await user.click(remove);

  expect(document.activeElement).toBe(remove);
  expect(screen.getByText("No tickets chosen yet.")).toBeDefined();
});

test("without a connection the customer is told at once", async () => {
  fakeApi({ [ROUTES.tickets]: () => ok(TICKETS), [ROUTES.createOrder]: noAnswer });
  const { user } = renderApp("/");
  await user.click(await addGold());
  onlineManager.setOnline(false);
  try {
    await user.click(checkoutButton());

    expect((await screen.findByRole("alert")).textContent).toContain("We could not reach the server");
  } finally {
    onlineManager.setOnline(true);
  }
});
