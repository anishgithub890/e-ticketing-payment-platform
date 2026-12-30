import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { saveCheckoutToken } from "../../src/common/session-store";
import { fakeApi, inTurn, noAnswer, ok, order, ORDER_ID, orderTickets, paidByCard, payment, refused, ROUTES, TOKEN, waitingForQr } from "../support/fake-api";
import { renderApp } from "../support/render-app";

const paid = () => ok(order({ status: "PAID" }));

function openConfirmation() {
  saveCheckoutToken(ORDER_ID, TOKEN);
  return renderApp(`/confirmation/${ORDER_ID}`);
}

test("shows the transaction ID, reference and time, also after a refresh", async () => {
  fakeApi({ [ROUTES.order]: paid, [ROUTES.orderTickets]: () => ok(orderTickets()), [ROUTES.payment]: () => ok(paidByCard()) });
  openConfirmation();

  const text = (await screen.findByRole("article", { name: "Receipt" })).textContent;

  expect(text).toContain("TXN-TEST1");
  expect(text).toContain("CARD-TEST1");
  expect(text).toContain("30 Dec 2026");
  expect(text).toContain("VISA ending 4242");
  expect(text).toContain("2 × Gold");
  expect(text).toMatch(/AED\s200\.00/);
  expect(text).toContain("Your tickets are confirmed.");
});

test("shows the receipt at once and confirms the tickets when they are ready", async () => {
  fakeApi({ [ROUTES.order]: inTurn(() => ok(order()), paid), [ROUTES.orderTickets]: () => ok(orderTickets()), [ROUTES.payment]: () => ok(paidByCard()) });
  openConfirmation();

  expect(await screen.findByText("Finalising your tickets…")).toBeDefined();
  expect(await screen.findByText("Your tickets are confirmed.", undefined, { timeout: 3000 })).toBeDefined();
});

test("names the QR scheme that was used", async () => {
  fakeApi({
    [ROUTES.order]: paid,
    [ROUTES.orderTickets]: () => ok(orderTickets()), [ROUTES.payment]: () => ok({ ...paidByCard(), method: "QR", display: { scheme: "QRIS" } }),
  });
  openConfirmation();

  expect(await screen.findByText("QRIS QR code")).toBeDefined();
});

test.each([
  ["unpaid", payment],
  ["still processing", waitingForQr],
])("an order that is %s goes back to checkout", async (_name, current) => {
  fakeApi({ [ROUTES.order]: () => ok(order()), [ROUTES.orderTickets]: () => ok(orderTickets()), [ROUTES.payment]: () => ok(current()) });
  const { router } = openConfirmation();

  await screen.findByRole("heading", { name: "Checkout" });
  expect(router.state.location.pathname).toBe(`/checkout/${ORDER_ID}`);
});

test("another person's order is not shown", async () => {
  fakeApi({ [ROUTES.order]: () => refused(404, "ORDER_NOT_FOUND") });
  openConfirmation();

  expect(await screen.findByText("This checkout is not available here")).toBeDefined();
});

test("when the receipt cannot be loaded, trying again loads it", async () => {
  fakeApi({ [ROUTES.order]: paid, [ROUTES.orderTickets]: () => ok(orderTickets()), [ROUTES.payment]: inTurn(noAnswer, noAnswer, noAnswer, () => ok(paidByCard())) });
  const { user } = openConfirmation();

  await user.click(await screen.findByRole("button", { name: "Try again" }));

  expect(await screen.findByRole("article", { name: "Receipt" })).toBeDefined();
});
