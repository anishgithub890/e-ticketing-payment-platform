import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { expect, test, vi } from "vitest";
import { CrashPage } from "../../src/common/MessagePages";
import { fakeApi, ok, ROUTES, TICKETS } from "../support/fake-api";
import { renderApp } from "../support/render-app";

test("an unknown address leads back to the shop, and the new page takes focus", async () => {
  fakeApi({ [ROUTES.tickets]: () => ok(TICKETS) });
  const { user } = renderApp("/nothing-here");
  expect(screen.getByRole("heading", { name: "Page not found" })).toBeDefined();

  await user.click(screen.getByRole("link", { name: "Choose tickets" }));

  const heading = await screen.findByRole("heading", { name: "Choose your tickets" });
  expect(document.activeElement).toBe(heading);
  expect(document.title).toBe("Choose your tickets | E-Ticketing");
});

test("a page that breaks says that nothing is charged twice and offers a reload", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
  const Broken = () => {
    throw new Error("broken");
  };
  render(<RouterProvider router={createMemoryRouter([{ path: "/", element: <Broken />, errorElement: <CrashPage /> }])} />);

  await userEvent.click(screen.getByRole("button", { name: "Reload the page" }));

  expect(screen.getByText(/will not be charged twice/)).toBeDefined();
  expect(reload).toHaveBeenCalledOnce();
});
