import { z } from "zod";

const MINIMUM_SECRET_LENGTH = 16;
const serviceUrl = z.url({ protocol: /^https?$/ });
const secret = z.string().min(MINIMUM_SECRET_LENGTH);

const configSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  TICKET_SERVICE_URL: serviceUrl,
  TICKET_SERVICE_SECRET: secret,
  LEDGER_SERVICE_URL: serviceUrl,
  LEDGER_SERVICE_SECRET: secret,
  CONFIRMS_PER_MINUTE: z.coerce.number().int().min(1).default(30),
  TICKET_CLIENT_SECRET_SHA256: z.string().regex(/^[0-9a-fA-F]{64}$/),
});

/** Reads settings and fails at startup, naming the bad settings but never their values. */
export function loadConfig(env: NodeJS.ProcessEnv) {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    const names = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Missing or invalid settings: ${names}`);
  }
  const settings = result.data;
  return {
    databaseUrl: settings.DATABASE_URL,
    port: settings.PORT,
    confirmsPerMinute: settings.CONFIRMS_PER_MINUTE,
    ticketSecretHash: Buffer.from(settings.TICKET_CLIENT_SECRET_SHA256, "hex"),
    receivers: [
      {
        destination: "ticket",
        url: new URL("/internal/payment-events", settings.TICKET_SERVICE_URL).href,
        clientSecret: settings.TICKET_SERVICE_SECRET,
      },
      {
        destination: "ledger",
        url: new URL("/internal/events", settings.LEDGER_SERVICE_URL).href,
        clientSecret: settings.LEDGER_SERVICE_SECRET,
      },
    ],
  } as const;
}
