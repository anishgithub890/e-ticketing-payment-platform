import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ApiError } from "./api-error.js";
import { fail } from "./api-response.js";
import { isDatabaseUnavailable } from "./database.js";

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const known = toApiError(error);
    if (known.statusCode >= 500) {
      request.log.error({ err: error }, `Request failed with ${known.code}`);
    } else {
      // The original message is not logged, because it might quote the body and with it a card number.
      request.log.info({ code: known.code }, "Request refused");
    }
    return send(request, reply, known);
  });

  app.setNotFoundHandler((request, reply) =>
    send(request, reply, new ApiError(404, "NOT_FOUND", "This address does not exist.")),
  );
}

function send(request: FastifyRequest, reply: FastifyReply, error: ApiError) {
  return reply
    .code(error.statusCode)
    .send(fail(error.code, error.message, error.details, { correlationId: request.id }));
}

function toApiError(error: FastifyError): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (error.validationContext === "headers") {
    return new ApiError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key header containing a UUID.");
  }
  if (error.validation) {
    const fields = error.validation.map((issue) => `Check ${issue.instancePath || "the request"}.`);
    return new ApiError(400, "INVALID_REQUEST", "The request is not valid.", [...new Set(fields)]);
  }
  if (error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500) {
    return new ApiError(error.statusCode, "INVALID_REQUEST", "The request is not valid.");
  }
  return isDatabaseUnavailable(error)
    ? new ApiError(503, "SERVICE_BUSY", "The service is busy. Please try again.")
    : new ApiError(500, "INTERNAL_ERROR", "Something went wrong. Please try again.");
}
