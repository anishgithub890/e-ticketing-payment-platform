import { expect, test, type Page } from "@playwright/test";
import { expectReceipt, expectUsable, openCheckout, payWithTestCard, transactionId } from "../../support/shop";

const { BACKOFFICE_USERNAME = "", BACKOFFICE_PASSWORD = "" } = process.env;

async function signIn(page: Page, password = BACKOFFICE_PASSWORD): Promise<void> {
  await page.getByLabel("Username").fill(BACKOFFICE_USERNAME);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("a new purchase appears in the transactions and the ledger", async ({ page }) => {
  await openCheckout(page);
  await payWithTestCard(page);
  await expectReceipt(page);
  const id = await transactionId(page);

  await page.getByRole("link", { name: "Backoffice" }).click();
  await expect(page.getByRole("heading", { name: "Backoffice sign-in" })).toBeVisible();
  await expectUsable(page);
  await signIn(page);
  await expect(page.getByRole("table", { name: "Tickets by type" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Totals by record" })).toBeVisible();
  await expectUsable(page);

  await page.getByRole("link", { name: "Transactions" }).click();
  await expect(page.getByRole("row", { name: new RegExp(id) })).toContainText("AED 100.00");
  await expectUsable(page);

  await page.getByRole("link", { name: "Ledger" }).click();
  await expect(page.getByRole("row", { name: new RegExp(id) })).toContainText("1010", { timeout: 15_000 });
  await expectUsable(page);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Ledger" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Backoffice sign-in" })).toBeVisible();
  await page.goto("/backoffice/ledger");
  await expect(page.getByRole("heading", { name: "Backoffice sign-in" })).toBeVisible();
});

test("a wrong password is refused", async ({ page }) => {
  await page.goto("/backoffice/login");
  await signIn(page, "wrong-password");
  await expect(page.getByText("The username or password is wrong.")).toBeVisible();
});

test("the API documentation shows all three services", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await page.goto("/docs");
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toContainText("Ticket Service");
  for (const name of ["Payment Service", "Ledger Service"]) {
    const definitions = page.getByLabel("Select a definition");
    const option = definitions.locator("option", { hasText: name });
    await definitions.selectOption(await option.getAttribute("value"));
    await expect(title).toContainText(name);
  }
  expect(problems).toEqual([]);
});
