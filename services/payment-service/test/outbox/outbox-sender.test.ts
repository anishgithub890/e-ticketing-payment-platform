import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { claimEvents, markFailed } from "../../src/outbox/outbox-events.js";
import { backoffMs, sendWaitingEvents, type Receiver } from "../../src/outbox/outbox-sender.js";
import { CARD, useTestApp } from "../support/test-app.js";

const { context, owner } = useTestApp();

interface Received {
  readonly headers: IncomingHttpHeaders;
  readonly body: { eventId: string; correlationId: string };
}

let server: Server;
let received: Received[];
let answer: number | "never";
let receiver: Receiver;

beforeEach(async () => {
  received = [];
  answer = 200;
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        headers: request.headers, body: JSON.parse(Buffer.concat(chunks).toString()) as Received["body"],
      });
      if (answer !== "never") {
        response.writeHead(answer, { location: "/elsewhere" }).end("secret response text");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  receiver = {
    destination: "ticket", url: `http://127.0.0.1:${String(port)}/events`, clientSecret: "sender-test-secret",
  };
});

afterEach(() => new Promise((resolve) => {
  server.closeAllConnections();
  server.close(resolve);
}));

const send = () => sendWaitingEvents(context.app.pool, receiver, context.app.fastify.log);
const pay = async () => context.app.confirm(await context.app.register(), CARD);
const makeDue = () => owner.query("UPDATE outbox_events SET next_attempt_at = now() WHERE delivered_at IS NULL");
const firstTicketEvent = async () => {
  const { rows } = await owner.query<{ id: string }>(
    "SELECT min(id) AS id FROM outbox_events WHERE destination = 'ticket'");
  return rows[0]?.id ?? "0";
};
const stateOf = async (destination: string) => {
  const { rows } = await owner.query<{ attempts: number; error: string | null; delivered: boolean; wait: number }>(
    `SELECT attempts, last_error AS error, delivered_at IS NOT NULL AS delivered,
       extract(epoch FROM next_attempt_at - clock_timestamp())::float AS wait
     FROM outbox_events WHERE destination = $1 ORDER BY id`, [destination]);
  return rows;
};

describe("sending events", () => {
  test("delivers once with credentials, and leaves the other receiver's event alone", async () => {
    await pay();

    await send();
    await makeDue();
    await send();

    expect(received).toHaveLength(1);
    expect(received[0]?.headers).toMatchObject({
      "x-client-id": "payment-service", "x-client-secret": "sender-test-secret",
      "x-correlation-id": received[0]?.body.correlationId,
    });
    expect(await stateOf("ticket")).toMatchObject([{ delivered: true, attempts: 1, error: null }]);
    expect(await stateOf("ledger")).toMatchObject([{ delivered: false, attempts: 0 }]);
  });

  test("a failed event waits, is sent again unchanged, and is then delivered", async () => {
    await pay();
    answer = 503;

    await send();
    const [failed] = await stateOf("ticket");
    await send();
    expect(received).toHaveLength(1);
    answer = 201;
    await makeDue();
    await send();

    expect(failed).toMatchObject({ delivered: false, error: "HTTP 503" });
    expect(failed?.wait).toBeLessThan(1.1);
    expect(received).toHaveLength(2);
    expect(received[1]?.body).toEqual(received[0]?.body);
    expect(await stateOf("ticket")).toMatchObject([{ delivered: true, attempts: 2, error: null }]);
  });

  test("simultaneous senders do not send the same event twice", async () => {
    await Promise.all(Array.from({ length: 12 }, pay));

    await Promise.all(Array.from({ length: 6 }, send));

    expect(received).toHaveLength(12);
    expect(new Set(received.map((event) => event.body.eventId)).size).toBe(12);
  });

  test("takes at most five events at a time, oldest first", async () => {
    await Promise.all(Array.from({ length: 7 }, pay));

    await send();

    expect(received).toHaveLength(5);
  });

  test("a receiver that never answers is given up after 3 seconds", async () => {
    await pay();
    answer = "never";
    const start = Date.now();

    await send();

    expect(Date.now() - start).toBeLessThan(4000);
    expect(await stateOf("ticket")).toMatchObject([{ delivered: false, error: "Timed out" }]);
  });

  test("a redirect is not followed, so the secret goes nowhere else", async () => {
    await pay();
    answer = 307;

    await send();

    expect(received).toHaveLength(1);
    expect(await stateOf("ticket")).toMatchObject([{ delivered: false, error: "Could not connect" }]);
  });

  test("an event claimed by a process that stopped becomes available again", async () => {
    await pay();
    await owner.query("UPDATE outbox_events SET attempts = 1, next_attempt_at = now() + interval '30 seconds'");

    await send();
    expect(received).toHaveLength(0);
    await makeDue();
    await send();

    expect(received).toHaveLength(1);
  });
});

test("the result of an old attempt does not disturb a newer one", async () => {
  await pay();
  const [event] = await claimEvents(context.app.pool, "ticket");
  if (!event) throw new Error("No event was claimed");
  await owner.query("UPDATE outbox_events SET attempts = attempts + 1");

  await markFailed(context.app.pool, event, "late answer", 0);

  const [state] = await stateOf("ticket");
  expect(state?.error).toBeNull();
  expect(state?.wait).toBeGreaterThan(20);
});

test("if one result cannot be saved, the run still waits for the other deliveries", async () => {
  await pay();
  await pay();
  await owner.query(`ALTER TABLE outbox_events ADD CONSTRAINT broken
    CHECK (delivered_at IS NULL OR id <> ${await firstTicketEvent()})`);
  try {
    await expect(send()).rejects.toThrow("broken");
    expect((await stateOf("ticket")).filter((state) => state.delivered)).toHaveLength(1);
  } finally {
    await owner.query("ALTER TABLE outbox_events DROP CONSTRAINT broken");
  }
});

describe("events that need attention", () => {
  test.each([[400, 0, true], [409, 0, true], [422, 0, true], [500, 0, false], [500, 9, true]])(
    "status %i after %i earlier attempts raises an alarm: %s", async (status, attempts, isAlarm) => {
      await pay();
      await owner.query("UPDATE outbox_events SET attempts = $1", [attempts]);
      answer = status;

      await send();

      const logs = context.app.logs.join();
      expect(logs.includes("A payment event needs attention")).toBe(isAlarm);
      expect(logs).not.toContain("sender-test-secret");
      expect(logs).not.toContain("secret response text");
      expect((await stateOf("ticket"))[0]?.delivered).toBe(false);
    });
});

test("the pause doubles up to 60 seconds, shortened by at most half", () => {
  expect([1, 2, 3, 7, 1000].map((attempts) => backoffMs(attempts, () => 1))).toEqual([1000, 2000, 4000, 60000, 60000]);
  expect(backoffMs(3, () => 0)).toBe(2000);
});
