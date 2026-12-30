import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { ApiFailure } from "../api/client";
import { Loading } from "../common/Loading";
import { FailureNotice } from "../common/Notice";

export const SESSION_KEY = ["backoffice", "session"] as const;
const UNAUTHORIZED = 401;

interface ReportProps<T> {
  readonly query: UseQueryResult<T>;
  readonly label: string;
  readonly children: (data: T) => ReactNode;
}

/** Shows one report, or why it is missing. An ended session always leads back to the sign-in page. */
export function Report<T>({ query, label, children }: ReportProps<T>) {
  if (query.error instanceof ApiFailure && query.error.status === UNAUTHORIZED) {
    return <Navigate to="/backoffice/login" replace />;
  }
  if (query.isError) {
    return <FailureNotice error={query.error} onRetry={() => void query.refetch()} />;
  }
  return query.data === undefined ? <Loading label={label} blocks={[180]} /> : children(query.data);
}
