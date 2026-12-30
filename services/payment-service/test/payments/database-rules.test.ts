import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { CARD, useTestApp } from "../support/test-app.js";

const { context, owner, count } = useTestApp();
const NOT_ALLOWED = "42501";
const CHECK_FAILED = "23514";
const DUPLICATE = "23505";
const NO_MATCHING_PAYMENT = "23503";

describe("rules that hold even if the service's code is wrong", () => {
  test.each([
    ["UPDATE payments SET amount_minor = 1", NOT_ALLOWED],
    ["UPDATE payments SET currency = 'USD'", NOT_ALLOWED],
    ["UPDATE payments SET order_id = gen_random_uuid()", NOT_ALLOWED],
    ["UPDATE payments SET expires_at = now()", NOT_ALLOWED],
    ["UPDATE payments SET checkout_token_hash = checkout_token_hash", NOT_ALLOWED],
    ["DELETE FROM payments", NOT_ALLOWED],
    ["UPDATE transactions SET amount_minor = 1", NOT_ALLOWED],
    ["DELETE FROM transactions", NOT_ALLOWED],
    ["UPDATE outbox_events SET payload = '{}'", NOT_ALLOWED],
    ["DELETE FROM outbox_events", NOT_ALLOWED],
    ["UPDATE payments SET status = 'PROCESSING', process_after = NULL", CHECK_FAILED],
    ["UPDATE payments SET confirm_key = NULL", CHECK_FAILED],
    ["UPDATE payments SET status = 'LOST'", CHECK_FAILED],
  ])("%s is refused", async (sql, code) => {
    await context.app.confirm(await context.app.register(), CARD);

    await expect(context.app.pool.query(sql)).rejects.toMatchObject({ code });
  });

  test("a transaction must equal its payment, and there can be only one", async () => {
    const order = await context.app.register();
    const insert = (amount: number) => context.app.pool.query(
      `INSERT INTO transactions VALUES (gen_random_uuid(), $1, $2, $3, $1, 'CARD', $4, 'AED', now())`,
      [randomUUID(), order.paymentId, order.orderId, amount]);

    await expect(insert(1)).rejects.toMatchObject({ code: NO_MATCHING_PAYMENT });
    await insert(70000);
    await expect(insert(70000)).rejects.toMatchObject({ code: DUPLICATE });
  });
});

test("if the event cannot be saved, the payment does not succeed either", async () => {
  const order = await context.app.register();
  await owner.query("ALTER TABLE outbox_events ADD CONSTRAINT broken CHECK (destination <> 'ledger')");
  try {
    const response = await context.app.confirm(order, CARD);

    expect(response.statusCode).toBe(500);
    expect(await count("transactions")).toBe(0);
    expect((await owner.query<{ status: string }>("SELECT status FROM payments")).rows[0]?.status).toBe("CREATED");
  } finally {
    await owner.query("ALTER TABLE outbox_events DROP CONSTRAINT broken");
  }
});

test.each(["UPDATE transactions SET method = 'X'", "DELETE FROM transactions", "TRUNCATE transactions"])(
  "not even the owner login can run: %s", async (sql) => {
    await context.app.confirm(await context.app.register(), CARD);

    await expect(owner.query(sql)).rejects.toThrow("Transactions cannot be changed or removed");
    expect(await count("transactions")).toBe(1);
  });
