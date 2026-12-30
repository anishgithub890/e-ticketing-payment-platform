import type { FastifyBaseLogger } from "fastify";
import type { Queryable } from "../payments/payment-repository.js";
import { claimEvents, markDelivered, markFailed, type Destination, type OutboxEvent } from "./outbox-events.js";

export interface Receiver {
  readonly destination: Destination;
  readonly url: string;
  readonly clientSecret: string;
}

const CLIENT_ID = "payment-service";
const TIMEOUT_MS = 3000;
const MAX_BACKOFF_MS = 60_000;
const ATTEMPTS_BEFORE_ALARM = 10;
const REFUSED = new Set(["HTTP 400", "HTTP 409", "HTTP 422"]);

/** Sends the waiting events for one receiver. An event is repeated until it is accepted, and never dropped. */
export async function sendWaitingEvents(db: Queryable, receiver: Receiver, log: FastifyBaseLogger): Promise<void> {
  const events = await claimEvents(db, receiver.destination);
  // Waits for every delivery, also if one fails, so that a shutdown never cuts one off.
  const results = await Promise.allSettled(events.map((event) => deliver(db, receiver, event, log)));
  const failure = results.find((result) => result.status === "rejected");
  if (failure) {
    throw failure.reason;
  }
}

async function deliver(db: Queryable, receiver: Receiver, event: OutboxEvent, log: FastifyBaseLogger): Promise<void> {
  const problem = await send(receiver, event);
  if (problem === null) {
    await markDelivered(db, event);
    return;
  }
  await markFailed(db, event, problem, backoffMs(event.attempts));
  const context = {
    eventId: event.eventId, paymentId: event.paymentId, correlationId: event.payload.correlationId,
    destination: receiver.destination, attempts: event.attempts, problem,
  };
  if (REFUSED.has(problem) || event.attempts >= ATTEMPTS_BEFORE_ALARM) {
    log.error(context, "A payment event needs attention");
  } else {
    log.warn(context, "A payment event was not delivered and will be sent again");
  }
}

/** Returns null on success, otherwise a short reason without any response content. */
async function send(receiver: Receiver, event: OutboxEvent): Promise<string | null> {
  try {
    const response = await fetch(receiver.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-client-id": CLIENT_ID,
        "x-client-secret": receiver.clientSecret,
        "x-correlation-id": event.payload.correlationId,
      },
      body: JSON.stringify(event.payload),
      // A redirect must never carry the secret to another address.
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.body?.cancel();
    return response.ok ? null : `HTTP ${String(response.status)}`;
  } catch (error) {
    return error instanceof Error && error.name === "TimeoutError" ? "Timed out" : "Could not connect";
  }
}

/** 1 s, 2 s, 4 s and so on up to 60 s, shortened at random so that many events do not retry together. */
export function backoffMs(attempts: number, random: () => number = Math.random): number {
  const full = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(attempts - 1, 10));
  return Math.round(full * (0.5 + random() / 2));
}
