/**
 * Engine cycling + engine selection persistence
 * (Property 46 / R18.3, Property 49 / R18.8, R18.9).
 *
 * `localStorage` does not exist in the node test environment, so each case
 * installs an explicit stub: a working store, a throwing store (private mode),
 * or nothing at all (SSR).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import type { Engine } from "@beacon/shared";

import {
  ENGINE_STORAGE_KEY,
  nextEngineId,
  readStoredEngineId,
  resolveEngineId,
  writeStoredEngineId,
} from "./engine-storage";

const NUM_RUNS = 100;

function makeEngine(id: number, index: number, isDefault: boolean): Engine {
  return {
    id,
    name: `Engine ${id}`,
    urlTemplate: `https://engine-${id}.test/?q={q}`,
    bang: `e${id}`,
    suggestKind: null,
    icon: null,
    position: (index + 1) * 1024,
    isDefault,
  };
}

/** Engines sorted by position with exactly one `isDefault` (Property 37). */
const engineListArb = fc
  .uniqueArray(fc.integer({ min: 1, max: 5000 }), {
    minLength: 1,
    maxLength: 8,
  })
  .chain((ids) =>
    fc
      .nat({ max: ids.length - 1 })
      .map((defaultIndex) =>
        ids.map((id, i) => makeEngine(id, i, i === defaultIndex)),
      ),
  );

/** Engines with no default at all (fallback must be the first entry). */
const noDefaultEngineListArb = fc
  .uniqueArray(fc.integer({ min: 1, max: 5000 }), {
    minLength: 1,
    maxLength: 8,
  })
  .map((ids) => ids.map((id, i) => makeEngine(id, i, false)));

/** Strings that can never resolve to an engine id. */
const junkStoredValueArb = fc.oneof(
  fc.constantFrom("", " ", "abc", "12abc", "NaN", "1e400", "null", "[]"),
  fc.string({ minLength: 1, maxLength: 12 }).filter((s) => {
    const n = Number(s);
    return !Number.isFinite(n);
  }),
);

interface StorageStub {
  store: Map<string, string>;
}

/** Install a minimal working localStorage stub. */
function installStorage(): StorageStub {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  });
  return { store };
}

/** Install a localStorage stub that throws on every access (private mode). */
function installThrowingStorage(): void {
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new DOMException("SecurityError");
    },
    setItem: () => {
      throw new DOMException("QuotaExceededError");
    },
    removeItem: () => {
      throw new DOMException("SecurityError");
    },
  });
}

function defaultIdOf(engines: readonly Engine[]): number {
  return (engines.find((e) => e.isDefault) ?? engines[0]!).id;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("nextEngineId cycle (R18.3)", () => {
  // Feature: beacon-web-mvp, Property 46: 引擎切换循环
  it("Property 46: next index equals (i + 1) mod L for any list and index", () => {
    // Validates: Requirements 18.3
    fc.assert(
      fc.property(engineListArb, fc.nat(), (engines, pick) => {
        const L = engines.length;
        const i = pick % L;
        const expected = engines[(i + 1) % L]!.id;

        expect(nextEngineId(engines, engines[i]!.id)).toBe(expected);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 46: 引擎切换循环
  it("Property 46: L presses visit every engine once and return to the start", () => {
    // Validates: Requirements 18.3
    fc.assert(
      fc.property(engineListArb, fc.nat(), (engines, pick) => {
        const L = engines.length;
        const startIndex = pick % L;
        const visited: number[] = [];

        let current: number | null = engines[startIndex]!.id;
        for (let step = 0; step < L; step++) {
          current = nextEngineId(engines, current);
          expect(current).not.toBeNull();
          visited.push(current!);
        }

        // Wraps at the end of the list back to the first engine.
        expect(new Set(visited).size).toBe(L);
        expect(current).toBe(engines[startIndex]!.id);
        expect(visited).toEqual(
          Array.from({ length: L }, (_, k) => engines[(startIndex + 1 + k) % L]!.id),
        );
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("edge: empty list yields null for any current id", () => {
    expect(nextEngineId([], null)).toBeNull();
    expect(nextEngineId([], 7)).toBeNull();
  });

  it("edge: unknown or null current id starts at the first engine", () => {
    const engines = [
      makeEngine(11, 0, false),
      makeEngine(22, 1, true),
      makeEngine(33, 2, false),
    ];
    expect(nextEngineId(engines, null)).toBe(11);
    expect(nextEngineId(engines, 999)).toBe(11);
    expect(nextEngineId(engines, 33)).toBe(11);
  });
});

describe("engine selection persistence (R18.8, R18.9)", () => {
  // Feature: beacon-web-mvp, Property 49: 引擎选择持久化往返
  it("Property 49: a stored id still present in the list is selected on next load", () => {
    // Validates: Requirements 18.8
    fc.assert(
      fc.property(engineListArb, fc.nat(), (engines, pick) => {
        installStorage();
        const target = engines[pick % engines.length]!;

        writeStoredEngineId(target.id);

        // Round-trip through the real storage key.
        expect(readStoredEngineId()).toBe(String(target.id));
        expect(resolveEngineId(engines, null)).toBe(target.id);
        vi.unstubAllGlobals();
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 49: 引擎选择持久化往返
  it("Property 49: a stored id absent from the list falls back to the default engine", () => {
    // Validates: Requirements 18.9
    fc.assert(
      fc.property(
        engineListArb,
        fc.integer({ min: 5001, max: 999_999 }),
        (engines, strayId) => {
          installStorage();
          expect(engines.some((e) => e.id === strayId)).toBe(false);

          writeStoredEngineId(strayId);

          expect(resolveEngineId(engines, null)).toBe(defaultIdOf(engines));
          vi.unstubAllGlobals();
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 49: 引擎选择持久化往返
  it("Property 49: never-written or unparsable storage falls back to the default engine", () => {
    // Validates: Requirements 18.9
    fc.assert(
      fc.property(engineListArb, junkStoredValueArb, (engines, junk) => {
        const expected = defaultIdOf(engines);

        // Never written.
        installStorage();
        expect(resolveEngineId(engines, null)).toBe(expected);

        // Written by hand with a value that is not an engine id.
        localStorage.setItem(ENGINE_STORAGE_KEY, junk);
        expect(resolveEngineId(engines, null)).toBe(expected);
        vi.unstubAllGlobals();
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 49: 引擎选择持久化往返
  it("Property 49: with no default engine the first list entry is selected", () => {
    // Validates: Requirements 18.9
    fc.assert(
      fc.property(noDefaultEngineListArb, junkStoredValueArb, (engines, junk) => {
        installStorage();
        localStorage.setItem(ENGINE_STORAGE_KEY, junk);

        expect(resolveEngineId(engines, null)).toBe(engines[0]!.id);
        vi.unstubAllGlobals();
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("edge: empty engine list resolves to null whatever is stored", () => {
    installStorage();
    localStorage.setItem(ENGINE_STORAGE_KEY, "42");
    expect(resolveEngineId([], null)).toBeNull();
    expect(resolveEngineId([], 42)).toBeNull();
  });

  it("edge: a preferred id in the list wins over storage", () => {
    installStorage();
    const engines = [makeEngine(1, 0, true), makeEngine(2, 1, false)];
    writeStoredEngineId(1);
    expect(resolveEngineId(engines, 2)).toBe(2);
    // A preferred id outside the list is ignored in favour of storage.
    expect(resolveEngineId(engines, 99)).toBe(1);
  });

  it("edge: throwing localStorage (private mode) never throws and keeps the default", () => {
    installThrowingStorage();
    const engines = [makeEngine(1, 0, false), makeEngine(2, 1, true)];

    expect(() => writeStoredEngineId(1)).not.toThrow();
    expect(readStoredEngineId()).toBeNull();
    expect(resolveEngineId(engines, null)).toBe(2);
  });

  it("edge: absent localStorage (SSR) reads null and writes nothing", () => {
    vi.unstubAllGlobals();
    const engines = [makeEngine(5, 0, false), makeEngine(6, 1, true)];

    expect(typeof localStorage).toBe("undefined");
    expect(readStoredEngineId()).toBeNull();
    expect(() => writeStoredEngineId(5)).not.toThrow();
    expect(resolveEngineId(engines, null)).toBe(6);
  });

  it("edge: explicit stored values bypass storage entirely", () => {
    const engines = [makeEngine(3, 0, true), makeEngine(4, 1, false)];
    expect(resolveEngineId(engines, null, "4")).toBe(4);
    expect(resolveEngineId(engines, null, "")).toBe(3);
    expect(resolveEngineId(engines, null, null)).toBe(3);
    expect(resolveEngineId(engines, null, "nope")).toBe(3);
  });
});
