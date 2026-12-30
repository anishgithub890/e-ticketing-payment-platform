import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { App } from "../../src/App";
import { saveCheckoutToken } from "../../src/common/session-store";
import { createQueryClient } from "../../src/query-client";
import { routes } from "../../src/routes";
import { ORDER_ID, TOKEN } from "./fake-api";

/** Renders the whole app at an address. A real retry waits seconds, so here it does not wait. */
export function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = createQueryClient();
  const defaults = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retryDelay: 0 } });
  render(<App router={router} queryClient={queryClient} />);
  return { user: userEvent.setup(), router, queryClient };
}

export function openCheckout() {
  saveCheckoutToken(ORDER_ID, TOKEN);
  return renderApp(`/checkout/${ORDER_ID}`);
}
