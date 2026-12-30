import { screen, waitFor } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { expect, test } from "vitest";
import {
  fakeApi, inTurn, noAnswer, ok, order, ORDER_ID, paidByCard, payment, refused, ROUTES, TOKEN, waitingForQr,
} from "../support/fake-api";
import { openCheckout, renderApp } from "../support/render-app";

const slowly = (answer: Response) => new Promise<Response>((resolve) => setTimeout(() => { resolve(answer); }, 300));
const open = { [ROUTES.order]: () => ok(order()), [ROUTES.payment]: () => ok(payment()) };
const paidOrder = () => ok(order({ status: "PAID", canPay: false }));

async function payWithTestCard(user: UserEvent) {
  await user.click(await screen.findByRole("button", { name: "Use the test card" }));
  await user.click(screen.getByRole("button", { name: /^Pay AED/ }));
}

const receipt = () => screen.findByRole("heading", { name: "Payment complete" });
const confirms = (calls: ReturnType<typeof fakeApi>) => calls.filter((call) => call.route === ROUTES.confirm);

test("pays by card and shows the receipt", async () => {
  const calls = fakeApi({
    [ROUTES.order]: inTurn(() => ok(order()), paidOrder),
    [ROUTES.payment]: () => ok(payment()),
    [ROUTES.confirm]: () => ok(paidByCard()),
  });
  const { user, queryClient } = openCheckout();

  await payWithTestCard(user);

  await receipt();
  expect(confirms(calls)).toHaveLength(1);
  expect(confirms(calls)[0]?.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
  expect(confirms(calls)[0]?.body).toMatchObject({ method: "CARD", details: { number: "4242 4242 4242 4242", expiryMonth: 12 } });
  const remembered = JSON.stringify([
    queryClient.getQueryCache().getAll().map((query) => query.state),
    queryClient.getMutationCache().getAll().map((mutation) => mutation.state),
    Object.entries(sessionStorage),
  ]);
  expect(remembered.replaceAll(" ", "")).not.toContain("4242424242424242");
});

test("a new order gets its payment registered first", async () => {
  const calls = fakeApi({
    ...open,
    [ROUTES.order]: () => ok(order({ paymentId: null })),
    [ROUTES.register]: inTurn(() => refused(503, "PAYMENT_UNAVAILABLE"), () => ok({ paymentId: payment().paymentId })),
  });
  openCheckout();

  expect(await screen.findByRole("button", { name: /^Pay AED/ })).toBeDefined();
  expect(calls.filter((call) => call.route === ROUTES.register)).toHaveLength(2);
});

test("mistakes are explained beside the field, which takes focus, and nothing is sent", async () => {
  const calls = fakeApi(open);
  const { user } = openCheckout();

  await user.click(await screen.findByRole("button", { name: /^Pay AED/ }));
  const number = screen.getByLabelText("Card number");
  expect(document.activeElement).toBe(number);
  expect(screen.getByText("Enter a card number.")).toBeDefined();
  expect(number.getAttribute("aria-describedby")).toBe("card-number-problem");

  await user.type(number, "4242424242424242");
  await user.type(screen.getByLabelText("Expiry date (MM/YY)"), "0120");
  await user.click(screen.getByRole("button", { name: /^Pay AED/ }));

  expect(screen.getByText("This card has expired.")).toBeDefined();
  expect(document.activeElement).toBe(screen.getByLabelText("Expiry date (MM/YY)"));
  expect(confirms(calls)).toHaveLength(0);
});

test("a refused card can be corrected", async () => {
  fakeApi({ ...open, [ROUTES.confirm]: () => refused(422, "INVALID_CARD", "Please check your card details.", ["Check the card number."]) });
  const { user } = openCheckout();

  await payWithTestCard(user);

  expect((await screen.findByRole("alert")).textContent).toContain("Check the card number.");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Pay AED/ }).disabled).toBe(false);
  expect(screen.getByLabelText<HTMLInputElement>("Card number").value).toBe("");
});

test("a lost answer to a payment that worked leads to the receipt, without paying again", async () => {
  const calls = fakeApi({
    [ROUTES.order]: () => ok(order()),
    [ROUTES.payment]: inTurn(() => ok(payment()), () => ok(paidByCard())),
    [ROUTES.confirm]: noAnswer,
  });
  const { user } = openCheckout();

  await payWithTestCard(user);

  await receipt();
  expect(confirms(calls)).toHaveLength(1);
});

test("a lost request can be tried again with the same key", async () => {
  const calls = fakeApi({ ...open, [ROUTES.confirm]: inTurn(noAnswer, () => ok(paidByCard())) });
  const { user } = openCheckout();
  await payWithTestCard(user);
  await screen.findByRole("alert");

  await payWithTestCard(user);

  await receipt();
  const [first, second] = confirms(calls).map((call) => call.headers.get("idempotency-key"));
  expect(first).toBeTruthy();
  expect(second).toBe(first);
});

test("while the result is unknown, the customer can check but not pay", async () => {
  fakeApi({
    [ROUTES.order]: () => ok(order()),
    [ROUTES.payment]: inTurn(() => ok(payment()), noAnswer, () => slowly(ok(payment()))),
    [ROUTES.confirm]: noAnswer,
  });
  const { user } = openCheckout();
  await payWithTestCard(user);

  const check = await screen.findByRole("button", { name: "Check my payment" });
  expect(screen.queryByRole("button", { name: /^Pay AED/ })).toBeNull();
  await user.click(check);
  expect(screen.getByText("We could not confirm your payment yet")).toBeDefined();
  expect(screen.getByRole("button", { name: "Checking…" })).toBeDefined();
  expect(screen.queryByText("Paying…")).toBeNull();

  expect(await screen.findByText(/You have not been charged/)).toBeDefined();
  expect(screen.getByRole("button", { name: /^Pay AED/ })).toBeDefined();
});

test("a payment already made in another tab leads to its receipt", async () => {
  fakeApi({
    [ROUTES.order]: () => ok(order()),
    [ROUTES.payment]: inTurn(() => ok(payment()), () => ok(paidByCard())),
    [ROUTES.confirm]: () => refused(409, "PAYMENT_ALREADY_CONFIRMED"),
  });
  const { user } = openCheckout();

  await payWithTestCard(user);

  expect(await receipt()).toBeDefined();
});

test("shows the QR code, then the receipt by itself", async () => {
  const calls = fakeApi({
    [ROUTES.order]: () => ok(order()),
    [ROUTES.payment]: inTurn(() => ok(payment()), () => ok(paidByCard())),
    [ROUTES.confirm]: () => ok(waitingForQr()),
  });
  const { user } = openCheckout();

  await user.click(await screen.findByRole("radio", { name: "UPI QR" }));
  await user.click(screen.getByRole("button", { name: /^Show UPI code/ }));

  expect(await screen.findByTitle("Simulated UPI code")).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: /with UPI$/ }));
  expect(screen.queryByRole("timer")).toBeNull();
  expect(confirms(calls)[0]?.body).toEqual({ method: "QR", details: { scheme: "UPI" } });
  await waitFor(receipt, { timeout: 3000 });
});

test("a QR payment still being processed is shown again after a refresh, even past the deadline", async () => {
  fakeApi({
    [ROUTES.order]: () => ok(order({ canPay: false, expiresAt: new Date(Date.now() - 1000).toISOString() })),
    [ROUTES.payment]: () => ok(waitingForQr()),
  });
  openCheckout();

  expect(await screen.findByTitle("Simulated UPI code")).toBeDefined();
});

test("a pending payment by a method these pages do not know is not shown as a QR code", async () => {
  const pending = payment({ status: "PROCESSING", method: "BANK_TRANSFER", nextAction: null });
  fakeApi({
    [ROUTES.order]: () => ok(order()),
    [ROUTES.payment]: inTurn(() => ok(pending), () => ok({ ...paidByCard(), method: "BANK_TRANSFER", display: {} })),
  });
  openCheckout();

  const heading = await screen.findByRole("heading", { name: /^Your payment of AED\s200\.00 is being processed$/ });
  expect(document.activeElement).toBe(heading);
  expect(screen.queryByTitle(/Simulated/)).toBeNull();
  await waitFor(receipt, { timeout: 3000 });
  expect(screen.getByText("Bank transfer")).toBeDefined();
});

test("when the hold runs out, paying is no longer possible and a new order is offered", async () => {
  fakeApi({ ...open, [ROUTES.order]: () => ok(order({ expiresAt: new Date(Date.now() + 1000).toISOString() })) });
  openCheckout();
  await screen.findByRole("button", { name: /^Pay AED/ });
  expect(screen.getByText("Less than one minute left to pay.")).toBeDefined();

  await screen.findByText("Your time to pay has run out", undefined, { timeout: 3000 });

  expect(screen.queryByRole("button", { name: /^Pay AED/ })).toBeNull();
  expect(screen.getByRole("link", { name: "Start a new order" })).toBeDefined();
});

const endingSoon = () => ok(order({ expiresAt: new Date(Date.now() + 500).toISOString() }));

test("when the hold ends after paying in a duplicated tab, the receipt is shown", async () => {
  fakeApi({ [ROUTES.order]: endingSoon, [ROUTES.payment]: inTurn(() => ok(payment()), () => ok(paidByCard())) });
  openCheckout();

  expect(await waitFor(receipt, { timeout: 3000 })).toBeDefined();
});

test("when the hold ends without a connection, nothing is claimed until the payment was read", async () => {
  fakeApi({
    [ROUTES.order]: endingSoon,
    [ROUTES.payment]: inTurn(() => ok(payment()), noAnswer, noAnswer, noAnswer, () => ok(payment())),
  });
  const { user } = openCheckout();

  const retry = await screen.findByRole("button", { name: "Try again" }, { timeout: 3000 });
  expect(screen.queryByText("Your time to pay has run out")).toBeNull();
  await user.click(retry);

  expect(await screen.findByText("Your time to pay has run out")).toBeDefined();
});

test("a payment sent just before the deadline still shows its result", async () => {
  fakeApi({
    ...open,
    [ROUTES.order]: () => ok(order({ expiresAt: new Date(Date.now() + 1500).toISOString() })),
    [ROUTES.confirm]: () => new Promise((resolve) => setTimeout(() => { resolve(ok(paidByCard())); }, 2000)),
  });
  const { user } = openCheckout();

  await payWithTestCard(user);
  await waitFor(() => { expect(screen.getByRole("timer").textContent).toBe("0:00"); }, { timeout: 3000 });

  expect(screen.queryByText("Your time to pay has run out")).toBeNull();
  await waitFor(receipt, { timeout: 3000 });
});

test.each([
  ["an expired order", { [ROUTES.order]: () => ok(order({ status: "EXPIRED" })) }],
  ["a cancelled payment", { ...open, [ROUTES.payment]: () => ok(payment({ status: "CANCELLED" })) }],
  ["an order that expired before payment", {
    [ROUTES.order]: () => ok(order({ paymentId: null })),
    [ROUTES.register]: () => refused(409, "ORDER_EXPIRED"),
  }],
])("%s says that the time has run out", async (_name, routes) => {
  fakeApi(routes);
  openCheckout();

  expect(await screen.findByText("Your time to pay has run out")).toBeDefined();
});

test("without this tab's token nothing is requested", () => {
  const calls = fakeApi({});
  renderApp(`/checkout/${ORDER_ID}`);

  expect(screen.getByText("This checkout is not available here")).toBeDefined();
  expect(calls).toHaveLength(0);
});

test("an ended session is explained", async () => {
  fakeApi({ [ROUTES.order]: () => refused(401, "CHECKOUT_SESSION_ENDED") });
  openCheckout();

  expect(await screen.findByText("This checkout is not available here")).toBeDefined();
});

test("when the order cannot be loaded, trying again loads it", async () => {
  fakeApi({ ...open, [ROUTES.order]: inTurn(noAnswer, noAnswer, noAnswer, () => ok(order())) });
  const { user } = openCheckout();

  await user.click(await screen.findByRole("button", { name: "Try again" }));

  expect(await screen.findByRole("button", { name: /^Pay AED/ })).toBeDefined();
});
