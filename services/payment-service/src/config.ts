import { z } from "zod";

const configSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
});

export interface Config {
  readonly databaseUrl: string;
  readonly port: number;
}

/** Reads settings and fails at startup, naming the bad settings but never their values. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    const names = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Missing or invalid settings: ${names}`);
  }
  return { databaseUrl: result.data.DATABASE_URL, port: result.data.PORT };
}
