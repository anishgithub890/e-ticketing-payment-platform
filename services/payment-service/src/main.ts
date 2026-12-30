import pg from "pg";
import { buildApp } from "./app.js";
import { repeat } from "./common/repeat.js";
import { loadConfig } from "./config.js";
import { sendWaitingEvents } from "./outbox/outbox-sender.js";
import { CardPaymentHandler } from "./payments/methods/card-payment-handler.js";
import { HandlerRegistry } from "./payments/methods/payment-method-handler.js";
import { QrPaymentHandler } from "./payments/methods/qr-payment-handler.js";
import { PaymentService } from "./payments/payment-service.js";
import { completeDuePayments } from "./payments/pending-payments.js";

const PENDING_CHECK_MS = 250;
const OUTBOX_CHECK_MS = 500;

const config = loadConfig(process.env);
const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  connectionTimeoutMillis: 3000,
  query_timeout: 5000,
});
// A new payment method needs its handler and one entry here.
const handlers = new HandlerRegistry([new CardPaymentHandler(), new QrPaymentHandler()]);
const payments = new PaymentService(pool, handlers);
const app = await buildApp({
  pool, payments, handlers, ticketSecretHash: config.ticketSecretHash, confirmsPerMinute: config.confirmsPerMinute,
  logger: { base: { service: "payment-service" } },
});

// An idle connection can drop when the database restarts. Without this, Node would exit.
pool.on("error", (error) => {
  app.log.error({ err: error }, "Idle database connection failed");
});

const workers = [
  repeat(() => completeDuePayments(payments, app.log), PENDING_CHECK_MS, (error) => {
    app.log.error({ err: error }, "The check for due payments failed and will be repeated");
  }),
  ...config.receivers.map((receiver) =>
    repeat(() => sendWaitingEvents(pool, receiver, app.log), OUTBOX_CHECK_MS, (error) => {
      app.log.error({ err: error, destination: receiver.destination }, "The outbox check failed and will be repeated");
    }),
  ),
];

async function shutDown(): Promise<void> {
  await app.close();
  await Promise.all(workers.map((worker) => worker.stop()));
  await pool.end();
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void shutDown());
}

await app.listen({ host: "0.0.0.0", port: config.port });
