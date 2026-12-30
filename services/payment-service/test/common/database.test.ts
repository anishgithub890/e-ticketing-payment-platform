import pg from "pg";
import { afterAll, describe, expect, inject, test } from "vitest";
import { inTransaction, isDatabaseUnavailable } from "../../src/common/database.js";

const pool = new pg.Pool({ connectionString: inject("appUrl"), max: 1 });
pool.on("error", () => undefined);
afterAll(() => pool.end());

describe("inTransaction", () => {
  test("a dropped connection is reported as unavailable, and the service keeps working", async () => {
    const work = inTransaction(pool, (client) => client.query("SELECT pg_terminate_backend(pg_backend_pid())"));

    const error: unknown = await work.catch((caught: unknown) => caught);

    expect(isDatabaseUnavailable(error)).toBe(true);
    await expect(inTransaction(pool, (client) => client.query("SELECT 1"))).resolves.toBeDefined();
  });
});

test("a connection lost between two statements is also reported as unavailable", async () => {
  const other = new pg.Client(inject("appUrl"));
  await other.connect();
  const work = inTransaction(pool, async (client) => {
    const { rows } = await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
    const lost = new Promise((resolve) => client.once("error", resolve));
    await other.query("SELECT pg_terminate_backend($1)", [rows[0]?.pid]);
    await lost;
    await client.query("SELECT 1");
  });

  const error: unknown = await work.catch((caught: unknown) => caught);
  await other.end();

  expect(isDatabaseUnavailable(error)).toBe(true);
});

test("a programming error is not reported as unavailable", () => {
  expect(isDatabaseUnavailable(new Error("oops"))).toBe(false);
  expect(isDatabaseUnavailable("oops")).toBe(false);
});
