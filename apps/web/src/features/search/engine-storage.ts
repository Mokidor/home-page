import type { Engine } from "@beacon/shared";

/** localStorage key for last-used engine id (Requirements 18.8, 18.9). */
export const ENGINE_STORAGE_KEY = "beacon.selectedEngineId";

/**
 * Resolve which engine should be selected:
 * 1. Prefer `preferredId` when it exists in the list
 * 2. Else prefer localStorage id when it exists in the list
 * 3. Else default engine (`isDefault`)
 * 4. Else first engine by position order (caller should pass sorted list)
 */
export function resolveEngineId(
  engines: readonly Engine[],
  preferredId: number | null | undefined,
  storedRaw: string | null = readStoredEngineId()
): number | null {
  if (engines.length === 0) return null;

  if (preferredId != null && engines.some((e) => e.id === preferredId)) {
    return preferredId;
  }

  if (storedRaw != null && storedRaw !== "") {
    const parsed = Number(storedRaw);
    if (Number.isFinite(parsed) && engines.some((e) => e.id === parsed)) {
      return parsed;
    }
  }

  const def = engines.find((e) => e.isDefault);
  if (def) return def.id;
  return engines[0]?.id ?? null;
}

export function readStoredEngineId(): string | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage.getItem(ENGINE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writeStoredEngineId(id: number): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(ENGINE_STORAGE_KEY, String(id));
  } catch {
    // private mode / quota — ignore
  }
}

/** Next engine id in cycle: `(index + 1) mod L` (Requirement 18.3 / Property 46). */
export function nextEngineId(
  engines: readonly Engine[],
  currentId: number | null
): number | null {
  if (engines.length === 0) return null;
  const idx = engines.findIndex((e) => e.id === currentId);
  const next = idx < 0 ? 0 : (idx + 1) % engines.length;
  return engines[next]!.id;
}
