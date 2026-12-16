/** @vitest-environment happy-dom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { BOOTSTRAP_KEY } from "../api/queries";
import { apiClient } from "../api/client";
import { PageRoute } from "./PageRoute";
import { NotFoundRedirect } from "./NotFoundRedirect";
import { SetupRoute } from "./SetupRoute";

describe("initialized private homepage for guests", () => {
  it.each(["/", "/setup"])("settles at a reachable login from %s with no visible pages", async start => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const bootstrap = {
      initialized: true, authenticated: false, pages: [], groups: [], links: [], engines: [], settings: {},
    };
    client.setQueryData(BOOTSTRAP_KEY, bootstrap);
    vi.spyOn(apiClient, "get").mockResolvedValue(bootstrap);
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const router = createMemoryRouter([
      { path: "/setup", element: <SetupRoute /> },
      { path: "/p/:slug", element: <PageRoute /> },
      { path: "*", element: <NotFoundRedirect /> },
    ], { initialEntries: [start + "?from=test"] });
    const paths: string[] = [];
    const unsub = router.subscribe(({ location }) => {
      paths.push(location.pathname);
      if (paths.length > 3) throw new Error("Redirect loop");
    });
    try {
      await act(async () => root.render(
        <QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>,
      ));
      expect(router.state.location.pathname).toBe("/p/home");
      expect(router.state.location.search).toBe("?from=test");
      expect(paths).toEqual(start === "/setup" ? ["/", "/p/home"] : ["/p/home"]);
      const login = host.querySelector<HTMLButtonElement>(".hp-login-entry-btn")!;
      await act(async () => login.click());
      expect(host.querySelector(".hp-login-dialog")).toBeTruthy();
      expect(host.querySelector(".hp-edit-toggle")).toBeNull();
    } finally {
      unsub();
      await act(async () => root.unmount());
      router.dispose();
      client.clear();
      host.remove();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});
