import { expect, test } from "@playwright/test";
import { expectReceipt, expectUsable, openCheckout, payWithTestCard } from "../../support/shop";

test("when the answer to a payment is lost, the customer gets the receipt and pays once", async ({ page }) => {
  await openCheckout(page);
  let sent = 0;
  await page.route("**/confirm", async (route) => {
    sent += 1;
    await route.fetch(); // The real service takes the payment, but its answer never arrives.
    await route.abort("connectionreset");
  });

  await payWithTestCard(page);

  await expectReceipt(page);
  expect(sent).toBe(1);
});

test("when the hold ends, paying stops and a new order can be started", async ({ page }) => {
  // Shortens the hold as the browser sees it, because waiting ten minutes would be too slow.
  await page.route(/\/api\/orders\/[0-9a-f-]{36}$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const expiresAt = new Date(Date.parse(body.data.serverTime) + 4000).toISOString();
    await route.fulfill({ response, json: { ...body, data: { ...body.data, expiresAt } } });
  });
  await openCheckout(page);

  await expect(page.getByText("Your time to pay has run out")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay AED/ })).toHaveCount(0);
  await expectUsable(page);
  await page.getByRole("link", { name: "Start a new order" }).click();
  await expect(page.getByRole("heading", { name: "Choose your tickets" })).toBeVisible();
});

test("a wrong card number is explained beside the field", async ({ page }) => {
  await openCheckout(page);
  await page.getByLabel("Card number").fill("4242424242424241");
  await page.getByLabel("Expiry date").fill("1230");
  await page.getByRole("button", { name: /^Pay AED/ }).click();

  await expect(page.getByText("This is not a valid card number.")).toBeVisible();
  await expect(page.getByLabel("Card number")).toBeFocused();
  await expectUsable(page);
});

test("another browser cannot open the checkout", async ({ page, browser }) => {
  await openCheckout(page);
  const stranger = await browser.newPage();
  await stranger.goto(page.url());

  await expect(stranger.getByText("This checkout is not available here")).toBeVisible();
  await stranger.close();
});

test("an unknown address leads back to the shop", async ({ page }) => {
  await page.goto("/nothing/here");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expectUsable(page);
  await page.getByRole("link", { name: "Choose tickets" }).click();
  await expect(page.getByRole("heading", { name: "Choose your tickets" })).toBeVisible();
});
