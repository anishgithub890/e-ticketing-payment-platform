import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export async function openCheckout(page: Page, ticket = "Gold"): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: `Add one ${ticket} ticket` }).click();
  await page.getByRole("button", { name: "Go to checkout" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay AED/ })).toBeVisible();
}

export async function payWithTestCard(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Use the test card" }).click();
  await page.getByRole("button", { name: /^Pay AED/ }).click();
}

export async function expectReceipt(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { name: "Payment complete" })).toBeVisible();
  await expect(page.getByText("Your tickets are confirmed.")).toBeVisible();
}

export async function transactionId(page: Page): Promise<string> {
  const receipt = page.getByRole("article", { name: "Receipt" });
  const value = await receipt.getByText("Transaction ID").locator("xpath=following-sibling::dd").innerText();
  expect(value).toMatch(/^TXN-[0-9A-Z]{16}$/);
  return value;
}

/** No known accessibility problem, and nothing wider than the screen. */
export async function expectUsable(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(" | ")}`)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
}
