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
    children: [
      { path: "/", element: <TicketsPage /> },
      { path: "/checkout/:orderId", element: <CheckoutPage /> },
      { path: "/confirmation/:orderId", element: <ConfirmationPage /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];
