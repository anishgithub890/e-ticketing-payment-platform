import pg from "pg";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig(process.env);
const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  connectionTimeoutMillis: 3000,
  query_timeout: 5000,
});
const app = buildApp({ pingDatabase: () => pool.query("SELECT 1") });

// An idle connection can drop when the database restarts. Without this, Node would exit.
pool.on("error", (error) => {
  app.log.error({ err: error }, "Idle database connection failed");
});

async function shutDown(): Promise<void> {
  await app.close();
  await pool.end();
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void shutDown());
}

await app.listen({ host: "0.0.0.0", port: config.port });
