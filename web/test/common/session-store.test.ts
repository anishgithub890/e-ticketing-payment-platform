import { expect, test, vi } from "vitest";
import { forgetOrderKey, orderKeyFor, paymentKeyFor, readCheckoutToken, saveCheckoutToken } from "../../src/common/session-store";

test("keeps one key for each payment and each selection", () => {
  expect(paymentKeyFor("a")).toBe(paymentKeyFor("a"));
  expect(paymentKeyFor("a")).not.toBe(paymentKeyFor("b"));
  expect(orderKeyFor("GOLDx1")).not.toBe(orderKeyFor("GOLDx2"));
});

test("a forgotten order key is replaced, so buying the same tickets again is a new order", () => {
  const first = orderKeyFor("GOLDx1");

  forgetOrderKey();

  expect(orderKeyFor("GOLDx1")).not.toBe(first);
});

test("going back to an earlier selection is a new order too", () => {
  const first = orderKeyFor("GOLDx1");
  orderKeyFor("GOLDx2");

  expect(orderKeyFor("GOLDx1")).not.toBe(first);
});

test("still works when the browser blocks storage", () => {
  const blocked = () => {
    throw new DOMException("Blocked", "SecurityError");
  };
  vi.stubGlobal("sessionStorage", { getItem: blocked, setItem: blocked, removeItem: blocked });

  saveCheckoutToken("order", "token");
  const key = orderKeyFor("VIPx1");

  expect(readCheckoutToken("order")).toBe("token");
  expect(orderKeyFor("VIPx1")).toBe(key);
  forgetOrderKey();
  expect(orderKeyFor("VIPx1")).not.toBe(key);
});
