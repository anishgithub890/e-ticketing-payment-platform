export interface ApiResponse<T> {
  readonly success: boolean;
  readonly data: T | null;
  readonly error: { readonly code: string; readonly message: string; readonly details: readonly string[] } | null;
  readonly meta: Readonly<Record<string, unknown>> | null;
}

export function ok<T>(data: T): { success: true; data: T; error: null; meta: null };
export function ok<T, M>(data: T, meta: M): { success: true; data: T; error: null; meta: M };
export function ok(data: unknown, meta: unknown = null) {
  return { success: true, data, error: null, meta };
}

export function fail(
  code: string,
  message: string,
  details: readonly string[] = [],
  meta: ApiResponse<never>["meta"] = null,
): ApiResponse<never> {
  return { success: false, data: null, error: { code, message, details }, meta };
}
