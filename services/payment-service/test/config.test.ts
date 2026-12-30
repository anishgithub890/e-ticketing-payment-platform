import { describe, expect, test } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  test("uses port 8080 by default", () => {
    const config = loadConfig({ DATABASE_URL: "postgres://u:p@db:5432/payment_db" });

    expect(config).toEqual({ databaseUrl: "postgres://u:p@db:5432/payment_db", port: 8080 });
  });

  test("throws naming the setting when it is missing", () => {
    expect(() => loadConfig({})).toThrow("DATABASE_URL");
  });

  test("never repeats an invalid value, because it may be a secret", () => {
    expect(() => loadConfig({ DATABASE_URL: "secret-value" })).toThrow(/^(?!.*secret-value).*DATABASE_URL/);
  });
});
