import type pg from "pg";
import { ApiError } from "./api-error.js";

/** Runs the work in one database transaction. Any error undoes all of it. */
export async function inTransaction<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  // The pool does not listen for errors on a borrowed connection. Without a listener, a dropped
  // connection would stop the whole process. The query itself still rejects.
  const ignore = () => undefined;
  client.on("error", ignore);
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    client.release();
    return result;
  } catch (error) {
    await undo(client, error);
    throw error;
  } finally {
    client.off("error", ignore);
  }
}

async function undo(client: pg.PoolClient, error: unknown): Promise<void> {
  if (!(error instanceof ApiError)) {
    // The connection may be broken or still busy. Closing it makes PostgreSQL roll back.
    client.release(true);
    return;
  }
  try {
    await client.query("ROLLBACK");
    client.release();
  } catch {
    client.release(true);
  }
}

const UNAVAILABLE_SQLSTATE = /^(08|53|57)|^(40001|40P01|55P03)$/;
const CONNECTION_ERRORS = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT", "EPIPE", "EAI_AGAIN"]);
const DRIVER_MESSAGES = /timeout exceeded when trying to connect|Query read timeout|Connection terminated|not queryable/;

/** True when trying again later can help, so the caller gets 503 instead of 500. */
export function isDatabaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const code = "code" in error && typeof error.code === "string" ? error.code : "";
  return UNAVAILABLE_SQLSTATE.test(code) || CONNECTION_ERRORS.has(code) || DRIVER_MESSAGES.test(error.message);
}
