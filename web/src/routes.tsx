import type { RouteObject } from "react-router";
import { CheckoutPage } from "./checkout/CheckoutPage";
import { Layout } from "./common/Layout";
import { CrashPage, NotFoundPage } from "./common/MessagePages";
import { ConfirmationPage } from "./confirmation/ConfirmationPage";
import { TicketsPage } from "./tickets/TicketsPage";

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    errorElement: <CrashPage />,
    HydrateFallback: () => null,
    children: [
      { path: "/", element: <TicketsPage /> },
      { path: "/checkout/:orderId", element: <CheckoutPage /> },
      { path: "/confirmation/:orderId", element: <ConfirmationPage /> },
      // Loaded only when opened, so customers do not download it.
      { path: "/backoffice/login", lazy: async () => ({ Component: (await import("./backoffice/LoginPage")).LoginPage }) },
      {
        path: "/backoffice",
        lazy: async () => ({ Component: (await import("./backoffice/BackofficeLayout")).BackofficeLayout }),
        children: [
          { index: true, lazy: async () => ({ Component: (await import("./backoffice/OverviewPage")).OverviewPage }) },
          {
            path: "transactions",
            lazy: async () => ({ Component: (await import("./backoffice/TransactionsPage")).TransactionsPage }),
          },
          { path: "ledger", lazy: async () => ({ Component: (await import("./backoffice/LedgerPage")).LedgerPage }) },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];
