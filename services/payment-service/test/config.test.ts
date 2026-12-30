import { describe, expect, test } from "vitest";
import { loadConfig } from "../src/config.js";

const VALID = {
  DATABASE_URL: "postgres://u:p@db:5432/payment_db",
  TICKET_SERVICE_URL: "http://ticket:8080",
  TICKET_SERVICE_SECRET: "a".repeat(16),
  LEDGER_SERVICE_URL: "http://ledger:8080",
  LEDGER_SERVICE_SECRET: "b".repeat(16),
  TICKET_CLIENT_SECRET_SHA256: "c".repeat(64),
};

describe("loadConfig", () => {
  test("uses port 8080 by default and builds the receiver addresses", () => {
    const config = loadConfig(VALID);

    expect(config.port).toBe(8080);
    expect(config.receivers.map((receiver) => [receiver.destination, receiver.url])).toEqual([
      ["ticket", "http://ticket:8080/internal/payment-events"],
      ["ledger", "http://ledger:8080/internal/events"],
    ]);
  });

  test.each(Object.keys(VALID))("throws naming %s when it is missing", (name) => {
    expect(() => loadConfig({ ...VALID, [name]: undefined })).toThrow(name);
  });

  test("never repeats an invalid value, because it may be a secret", () => {
    expect(() => loadConfig({ ...VALID, TICKET_SERVICE_SECRET: "short-value" }))
      .toThrow(/^(?!.*short-value).*TICKET_SERVICE_SECRET/);
  });
});
