export interface ApiResponse<T> {
  readonly success: boolean;
  readonly data: T | null;
  readonly error: { readonly code: string; readonly message: string } | null;
  readonly meta: Readonly<Record<string, unknown>> | null;
}

export function ok<T>(data: T): ApiResponse<T> {
  return { success: true, data, error: null, meta: null };
}

export function fail(code: string, message: string): ApiResponse<never> {
  return { success: false, data: null, error: { code, message }, meta: null };
}
