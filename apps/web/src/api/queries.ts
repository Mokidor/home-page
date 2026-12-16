import { useQuery } from "@tanstack/react-query";
import type { BootstrapResponse } from "@beacon/shared";

import { ApiClientError, apiClient } from "./client";

/** Single server data source key (design.md §1.3 / §3.4). */
export const BOOTSTRAP_KEY = ["bootstrap"] as const;

export function useBootstrapQuery() {
  return useQuery({
    queryKey: BOOTSTRAP_KEY,
    queryFn: async ({ signal }): Promise<BootstrapResponse> => {
      try {
        return await apiClient.get<BootstrapResponse>("/api/bootstrap", { signal });
      } catch (err) {
        // A closed site still has a login entry. Replace any stale admin snapshot.
        if (err instanceof ApiClientError && err.body.code === "VISITOR_MODE_OFF") {
          return { pages: [], groups: [], links: [], engines: [], settings: {},
            authenticated: false, initialized: true };
        }
        throw err;
      }
    },
    staleTime: 30_000,
  });
}
