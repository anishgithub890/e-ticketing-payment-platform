import { describe, expect, test } from "vitest";
import { buildApp } from "../src/app.js";

const databaseUp = () => Promise.resolve();
const databaseDown = () => Promise.reject(new Error("connect failed for user payment_app"));

describe("health endpoints", () => {
  test("live returns ok even when the database is down", async () => {
    const app = buildApp({ pingDatabase: databaseDown, logger: false });

    const response = await app.inject("/health/live");

    expect(response.statusCode).toBe(200);
  });

  test("ready returns ok when the database answers", async () => {
    const app = buildApp({ pingDatabase: databaseUp, logger: false });

    const response = await app.inject("/health/ready");

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ success: true, data: { status: "ready" }, error: null, meta: null });
  });

  test("ready returns 503 without leaking details when the database is down", async () => {
    const app = buildApp({ pingDatabase: databaseDown, logger: false });

    const response = await app.inject("/health/ready");

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ success: false, error: { code: "NOT_READY" } });
    expect(response.body).not.toContain("payment_app");
  });
});
