import { expect, test } from "@playwright/test";
import { expectReceipt, expectUsable, openCheckout, payWithTestCard, transactionId } from "../../support/shop";

test("buys by card, without a page reload, and every page survives a refresh", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await expectUsable(page);
  await page.evaluate(() => Object.assign(window, { isSamePage: true }));

  await page.getByRole("button", { name: "Add one Gold ticket" }).click();
  await page.getByRole("button", { name: "Add one VIP ticket" }).click();
  await page.getByRole("button", { name: "Go to checkout" }).click();
  await expect(page.getByRole("button", { name: /^Pay AED\s600\.00/ })).toBeVisible();
  await expectUsable(page);
  expect(await page.evaluate(() => "isSamePage" in window)).toBe(true);

  await page.reload();
  await payWithTestCard(page);
  await expectReceipt(page);
  await expectUsable(page);

  const before = await transactionId(page);
  await page.reload();
  await expectReceipt(page);
  expect(await transactionId(page)).toBe(before);
  await expect(page.getByText("VISA ending 4242")).toBeVisible();
});

for (const scheme of ["UPI", "QRIS"]) {
  test(`buys with a ${scheme} QR code that survives a refresh`, async ({ page }) => {
    await openCheckout(page);
    await page.getByRole("radio", { name: `${scheme} QR` }).check();
    await page.getByRole("button", { name: `Show ${scheme} code` }).click();
    const code = page.getByRole("img", { name: `Simulated ${scheme} code` });
    await expect(code).toBeVisible();
    await expectUsable(page);

    await page.reload();
    await expect(code).toBeVisible();

    await expect(page.getByRole("heading", { name: "Payment complete" })).toBeVisible({ timeout: 15_000 });
    await expectReceipt(page);
    await expect(page.getByText(`${scheme} QR code`)).toBeVisible();
  });
}

test("buys with the keyboard only", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("listitem")).toHaveCount(3);
  const tabTo = async (name: RegExp) => {
    for (let presses = 0; presses < 25; presses += 1) {
      await page.keyboard.press("Tab");
      const label = await page.evaluate(() => {
        const element = document.activeElement;
        return element?.getAttribute("aria-label") ?? element?.textContent ?? "";
      });
      if (name.test(label)) return;
    }
    throw new Error(`${String(name)} cannot be reached with Tab.`);
  };

  await tabTo(/^Add one Gold ticket$/);
  await page.keyboard.press("Enter");
  await tabTo(/^Go to checkout$/);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeFocused();
  await expect(page.getByRole("button", { name: /^Pay AED/ })).toBeVisible();
  await tabTo(/^Use the test card$/);
  await page.keyboard.press("Space");
  await tabTo(/^Pay AED/);
  await page.keyboard.press("Enter");

  await expectReceipt(page);
});
