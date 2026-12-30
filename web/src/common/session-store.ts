/**
 * What must survive a refresh: checkout tokens and request keys. Never card details.
 * Kept per browser tab. If the browser blocks storage, it lasts until the page is reloaded.
 */
const fallback = new Map<string, string>();

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key) ?? fallback.get(key) ?? null;
  } catch {
    return fallback.get(key) ?? null;
  }
}

function write(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    fallback.set(key, value);
  }
}

function remove(key: string): void {
  fallback.delete(key);
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Storage is blocked, so the value was only in the fallback.
  }
}

export const readCheckoutToken = (orderId: string): string | null => read(`checkout-token:${orderId}`);

export const saveCheckoutToken = (orderId: string, token: string): void => {
  write(`checkout-token:${orderId}`, token);
};

/** One key for each payment, so that trying again can never pay twice. */
export function paymentKeyFor(paymentId: string): string {
  const name = `payment-key:${paymentId}`;
  const stored = read(name);
  if (stored !== null) {
    return stored;
  }
  const key = crypto.randomUUID();
  write(name, key);
  return key;
}

const ORDER_KEY = "order-key";
const SEPARATOR = "=";

/** The same selection keeps its key until the server has answered. A changed selection gets a new one. */
export function orderKeyFor(selection: string): string {
  const [storedSelection, storedKey] = read(ORDER_KEY)?.split(SEPARATOR) ?? [];
  if (storedKey && storedSelection === selection) {
    return storedKey;
  }
  const key = crypto.randomUUID();
  write(ORDER_KEY, `${selection}${SEPARATOR}${key}`);
  return key;
}

export function forgetOrderKey(): void {
  remove(ORDER_KEY);
}
