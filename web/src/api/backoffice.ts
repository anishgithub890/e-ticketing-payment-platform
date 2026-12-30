import { type Page, request, requestPage } from "./client";
import type { components } from "./generated/ticket-service";

type Schemas = components["schemas"];
export type Session = Schemas["SessionResponse"];
export type Inventory = Schemas["InventoryResponse"];
export type Transaction = Schemas["TransactionResponse"];
export type Journal = Schemas["JournalResponse"];
export type Reconciliation = Schemas["ReconciliationResponse"];
export type CountAndTotal = Schemas["CountAndTotal"];

const BASE = "/api/backoffice";
const PAGE_SIZE = 20;

export const getSession = (): Promise<Session> => request(`${BASE}/session`);

export const signIn = (credentials: Schemas["SignInRequest"]): Promise<Session> =>
  request(`${BASE}/session`, { method: "POST", body: credentials });

export const signOut = (): Promise<unknown> => request(`${BASE}/session`, { method: "DELETE" });

export const getInventory = (): Promise<Inventory[]> => request(`${BASE}/inventory`);

export const getReconciliation = (): Promise<Reconciliation> => request(`${BASE}/reconciliation`);

export const getTransactions = (page: number): Promise<Page<Transaction>> =>
  requestPage(`${BASE}/transactions?page=${String(page)}&limit=${String(PAGE_SIZE)}`);

export const getJournals = (page: number): Promise<Page<Journal>> =>
  requestPage(`${BASE}/journal-entries?page=${String(page)}&limit=${String(PAGE_SIZE)}`);
