import { readdirSync, readFileSync } from "node:fs";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import type { TestProject } from "vitest/node";

const PASSWORD = "test-password";
const root = new URL("../../../../", import.meta.url);
const LOGINS = ["TICKET", "PAYMENT", "LEDGER"].flatMap((name) => [`${name}_OWNER_PASSWORD`, `${name}_APP_PASSWORD`]);

declare module "vitest" {
  export interface ProvidedContext {
    readonly appUrl: string;
    readonly ownerUrl: string;
  }
}

/** Starts a real PostgreSQL, prepared by the same init script and migrations as every other environment. */
export default async function startDatabase(project: TestProject): Promise<() => Promise<void>> {
  const container = await new PostgreSqlContainer("postgres:18.7-alpine")
    .withDatabase("postgres")
    .withUsername("postgres")
    .withPassword(PASSWORD)
    .withEnvironment(Object.fromEntries(LOGINS.map((name) => [name, PASSWORD])))
    .withCopyContentToContainer([{
      content: readFileSync(new URL("deploy/k8s/database/init.sh", root)),
      target: "/docker-entrypoint-initdb.d/init.sh",
    }])
    .start();
  const urlFor = (login: string) =>
    `postgres://${login}:${PASSWORD}@${container.getHost()}:${String(container.getPort())}/payment_db`;

  await migrate(urlFor("payment_owner"));
  project.provide("ownerUrl", urlFor("payment_owner"));
  project.provide("appUrl", urlFor("payment_app"));
  return async () => {
    await container.stop();
  };
}

async function migrate(ownerUrl: string): Promise<void> {
  const folder = new URL("services/payment-service/db/migrations/", root);
  const client = new pg.Client(ownerUrl);
  await client.connect();
  for (const file of readdirSync(folder).sort()) {
    const [up = ""] = readFileSync(new URL(file, folder), "utf8").split("-- migrate:down");
    await client.query(up);
  }
  await client.end();
}
