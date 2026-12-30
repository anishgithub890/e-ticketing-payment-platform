import { QueryClient } from "@tanstack/react-query";
import { isUnanswered } from "./api/client";

const MAX_RETRIES = 2;

/** Reads are repeated only if no answer came. A refusal would be the same the second time. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // "always": without a connection a request fails at once and says so, instead of waiting silently.
      queries: { networkMode: "always", retry: (failures, error) => failures < MAX_RETRIES && isUnanswered(error) },
      mutations: { networkMode: "always" },
    },
  });
}
