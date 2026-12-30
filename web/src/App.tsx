import { QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { RouterProvider } from "react-router/dom";
import type { createQueryClient } from "./query-client";

interface AppProps {
  readonly router: ComponentProps<typeof RouterProvider>["router"];
  readonly queryClient: ReturnType<typeof createQueryClient>;
}

export function App({ router, queryClient }: AppProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
