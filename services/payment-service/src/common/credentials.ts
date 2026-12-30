import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { ApiError } from "./api-error.js";

export function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Compares in constant time, so response times do not reveal how much of a secret was right. */
export function matchesHash(value: string, expectedHash: Buffer): boolean {
  return timingSafeEqual(sha256(value), expectedHash);
}

export function readBearerToken(request: FastifyRequest): string {
  const token = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
  if (token === undefined) {
    throw new ApiError(401, "CHECKOUT_TOKEN_REQUIRED", "A checkout token is required.");
  }
  return token;
}

/** Only the Ticket Service may call internal routes. This service knows just the hash of its secret. */
export function requireTicketService(secretHash: Buffer) {
  return (request: FastifyRequest): Promise<void> => {
    const { "x-client-id": id, "x-client-secret": secret } = request.headers;
    const isSecretRight = matchesHash(typeof secret === "string" ? secret : "", secretHash);
    return id === "ticket-service" && isSecretRight
      ? Promise.resolve()
      : Promise.reject(new ApiError(401, "INVALID_CLIENT", "Valid service credentials are required."));
  };
}
