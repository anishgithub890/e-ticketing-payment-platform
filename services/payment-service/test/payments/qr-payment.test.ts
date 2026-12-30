import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { completeDuePayments } from "../../src/payments/pending-payments.js";
import { dataOf, errorOf, QR, TestApp, useTestApp } from "../support/test-app.js";

const { context, owner, count, endWaiting, passDeadline } = useTestApp();
const runWorker = (app = context.app) => completeDuePayments(app.payments, app.fastify.log);

describe("paying by QR", () => {
  test("shows a code and waits exactly 8 seconds", async () => {
    const order = await context.app.register();
    const before = Date.now();

    const payment = dataOf(await context.app.confirm(order, QR));

    expect(payment).toMatchObject({ status: "PROCESSING", display: { scheme: "UPI" }, transaction: null });
    expect(payment.nextAction).toMatchObject({
      type: "SHOW_QR", payload: `SIMULATION:UPI:${order.paymentId}:AED:700.00`,
    });
    const wait = Date.parse(payment.nextAction?.completesAt ?? "") - before;
    expect(wait).toBeGreaterThan(7900);
    expect(wait).toBeLessThan(9000);
    expect(await count("transactions")).toBe(0);
  });

  test("does not succeed early, and succeeds when the wait is over", async () => {
    const order = await context.app.register();
    await context.app.confirm(order, QR);

    expect(await runWorker()).toBe(0);
    expect(await context.app.payments.completePending(order.paymentId)).toBeNull();
    await endWaiting(order);
    expect(await runWorker()).toBe(1);

    const payment = dataOf(await context.app.view(order));
    expect(payment).toMatchObject({ status: "SUCCEEDED", nextAction: null });
    expect(payment.transaction?.paymentReference).toMatch(/^UPI-/);
    expect(await count("outbox_events")).toBe(2);
  });

  test("the event carries the correlation ID of the customer's request, and each step is logged", async () => {
    const order = await context.app.register();
    const response = await context.app.confirm(order, QR);
    await endWaiting(order);
    await runWorker();

    const { rows } = await owner.query<{ id: string }>("SELECT payload->>'correlationId' AS id FROM outbox_events");
    expect(rows.map((row) => row.id)).toEqual(Array(2).fill(response.headers["x-correlation-id"]));
    const changes = context.app.logs
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line["paymentId"] === order.paymentId && line["orderId"] === order.orderId);
    expect(changes.map((line) => line["status"])).toEqual(["CREATED", "PROCESSING", "SUCCEEDED"]);
  });

  test("retrying keeps the same code and due time", async () => {
    const order = await context.app.register();
    const key = randomUUID();

    const first = await context.app.confirm(order, QR, key);
    const second = await context.app.confirm(order, QR, key);
    const otherScheme = await context.app.confirm(order, { method: "QR", details: { scheme: "QRIS" } }, key);

    expect(second.body).toBe(first.body);
    expect(errorOf(otherScheme).code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  test("started in time, it still succeeds after the deadline", async () => {
    const order = await context.app.register();
    await context.app.confirm(order, QR);
    await passDeadline(order);
    await endWaiting(order);

    expect(await runWorker()).toBe(1);
  });

  test("simultaneous workers complete it once", async () => {
    const order = await context.app.register();
    await context.app.confirm(order, QR);
    await endWaiting(order);

    const results = await Promise.all(
      Array.from({ length: 8 }, () => context.app.payments.completePending(order.paymentId)));

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await count("transactions")).toBe(1);
    expect(await count("outbox_events")).toBe(2);
  });

  test("key test 8: a payment started before a restart is completed by the new process", async () => {
    const before = await TestApp.start();
    const order = await before.register();
    await before.confirm(order, QR);
    await before.stop();
    await endWaiting(order);

    expect(await runWorker()).toBe(1);
  });

  test("one broken payment does not keep the others waiting", async () => {
    const [broken, healthy] = [await context.app.register(), await context.app.register()];
    await context.app.confirm(broken, QR);
    await context.app.confirm(healthy, QR);
    await owner.query("UPDATE payments SET method = 'REMOVED' WHERE id = $1", [broken.paymentId]);
    await endWaiting(broken);
    await endWaiting(healthy);

    expect(await runWorker()).toBe(1);
    expect(dataOf(await context.app.view(healthy)).status).toBe("SUCCEEDED");
    expect(context.app.logs.join()).toContain("Could not complete a pending payment");
  });
});
