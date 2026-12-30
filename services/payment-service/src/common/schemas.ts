import { z } from "zod";

export const errorSchema = z.object({
  success: z.literal(false),
  data: z.null(),
  error: z.object({ code: z.string(), message: z.string(), details: z.array(z.string()) }),
  meta: z.object({ correlationId: z.string() }).nullable(),
});

export function successSchema<T extends z.ZodType, M extends z.ZodType = z.ZodNull>(data: T, meta?: M) {
  return z.object({ success: z.literal(true), data, error: z.null(), meta: meta ?? z.null() });
}

/** Adds the documented error answers to a route. */
export function errors(...statusCodes: number[]) {
  return Object.fromEntries(statusCodes.map((code) => [code, errorSchema]));
}

export const idParams = z.object({ id: z.guid() });
