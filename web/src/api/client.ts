const TIMEOUT_MS = 15_000;
const NO_ANSWER = 0;

/** A request that did not produce a result. Status 0 means that no answer arrived. */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: readonly string[] = [],
  ) {
    super(message);
    this.name = "ApiFailure";
  }
}

/** True if the server may or may not have done the work, so only a safe retry can tell. */
export function isUnanswered(error: unknown): boolean {
  return !(error instanceof ApiFailure) || error.status === NO_ANSWER || error.status >= 500;
}

export function hasCode(error: unknown, ...codes: readonly string[]): boolean {
  return error instanceof ApiFailure && codes.includes(error.code);
}

/** Every service answers with this envelope. The generated types describe `data` for each address. */
interface Envelope {
  readonly success: boolean;
  readonly data: unknown;
  readonly meta?: unknown;
  readonly error: { readonly code: string; readonly message: string; readonly details?: readonly string[] } | null;
}

interface RequestOptions {
  readonly method?: "GET" | "POST" | "DELETE";
  readonly token?: string;
  readonly idempotencyKey?: string;
  readonly body?: unknown;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return (await requestEnvelope(path, options)).data as T;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
}

export async function requestPage<T>(path: string): Promise<Page<T>> {
  const { data, meta } = await requestEnvelope(path, {});
  return { ...(meta as Omit<Page<T>, "items">), items: data as readonly T[] };
}

async function requestEnvelope(path: string, options: RequestOptions): Promise<Envelope> {
  const response = await send(path, options);
  const envelope = await readEnvelope(response);
  if (response.ok && envelope?.success && envelope.data !== null) {
    return envelope;
  }
  if (envelope?.error) {
    const { code, message, details } = envelope.error;
    throw new ApiFailure(response.status, code, message, details);
  }
  // For example an error page from a proxy, or an answer that was cut off.
  throw new ApiFailure(response.ok ? NO_ANSWER : response.status, "UNREADABLE_ANSWER", "Something went wrong. Please try again.");
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  try {
    return await fetch(path, {
      method: options.method ?? "GET",
      headers: {
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(options.token === undefined ? {} : { Authorization: `Bearer ${options.token}` }),
        ...(options.idempotencyKey === undefined ? {} : { "Idempotency-Key": options.idempotencyKey }),
      },
      body: options.body === undefined ? null : JSON.stringify(options.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ApiFailure(NO_ANSWER, "NO_ANSWER", "We could not reach the server. Check your connection and try again.");
  }
}

async function readEnvelope(response: Response): Promise<Envelope | null> {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && "success" in body ? (body as Envelope) : null;
  } catch {
    return null;
  }
}
