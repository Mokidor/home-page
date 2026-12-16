/**
 * Import request assembly tests (requirements R34 AC8 / AC10).
 * Guards the slice selection used by the settings Data section: the settings
 * slice must stay opt-in, and replace must always carry confirmReplace.
 */

import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  EXPORT_FORMAT,
  EXPORT_SCHEMA_VERSION,
  importRequestSchema,
  type ExportBundle,
} from "@beacon/shared";

import {
  buildImportBody,
  buildImportInclude,
  type ImportStrategy,
} from "./import-request";

const NUM_RUNS = 100;

const tree = {
  format: EXPORT_FORMAT,
  version: EXPORT_SCHEMA_VERSION,
  exportedAt: 1_750_000_000_000,
  data: {
    pages: [
      { id: 1, slug: "home", name: "Home", icon: null, position: 1024, isPrivate: false },
    ],
    groups: [],
    links: [],
  },
} satisfies ExportBundle;

const engines = [{
  id: 1,
  name: "Search",
  urlTemplate: "https://example.com/?q={q}",
  bang: "s",
  suggestKind: null,
  icon: null,
  position: 1024,
  isDefault: true,
}];
const settings = { custom_css: ".hp-card { color: white; }" };

describe("buildImportInclude", () => {
  it("skips engines when a backup contains an empty engine list", () => {
    const bundle = { ...tree, data: { ...tree.data, engines: [] } };
    expect(buildImportInclude(bundle, true)).toEqual(["tree"]);
  });

  it("does not select an empty tree when only engines or settings are available", () => {
    const data = { pages: [], groups: [], links: [], engines, settings };
    const bundle = { ...tree, data };
    expect(buildImportInclude(bundle, false)).toEqual(["engines"]);
    expect(buildImportInclude(bundle, true)).toEqual(["engines", "settings"]);
    expect(importRequestSchema.safeParse(buildImportBody(bundle, "replace", true)).success).toBe(true);
  });

  it("does not produce a request with no selected data or opt in on the user's behalf", () => {
    const bundle = { ...tree, data: { ...tree.data, pages: [], settings } };
    expect(buildImportInclude(bundle, true)).toEqual(["settings"]);
    expect(() => buildImportBody(bundle, "merge", false)).toThrow();
    expect(() => buildImportBody(null, "replace", true)).toThrow();
  });
});

describe("buildImportBody", () => {
  it.each(["merge", "replace"] as const)("imports a single-page export with %s", (strategy) => {
    for (const includeSettings of [false, true]) {
      const body = buildImportBody(tree, strategy, includeSettings);
      expect(body.include).toEqual(["tree"]);
      expect(body.confirmReplace).toBe(strategy === "replace" ? true : undefined);
      expect(importRequestSchema.safeParse(body).success).toBe(true);
    }
  });

  // Feature: beacon-web-mvp, R34: settings slice is opt-in, replace is gated
  // **Validates: Requirements 34.8, 34.10**
  it("selects only available slices, requires settings opt-in and gates replace", () => {
    const strategyArb = fc.constantFrom<ImportStrategy>("merge", "replace");
    fc.assert(
      fc.property(
        strategyArb,
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (strategy, includeSettings, hasEngines, hasSettings) => {
          const bundle = {
            ...tree,
            data: {
              ...tree.data,
              ...(hasEngines ? { engines } : {}),
              ...(hasSettings ? { settings } : {}),
            },
          };
          const body = buildImportBody(bundle, strategy, includeSettings);
          expect(body.bundle).toBe(bundle);
          expect(body.strategy).toBe(strategy);
          expect(body.include).toEqual([
            "tree",
            ...(hasEngines ? ["engines"] : []),
            ...(hasSettings && includeSettings ? ["settings"] : []),
          ]);
          expect(importRequestSchema.safeParse(body).success).toBe(true);
          expect(body.confirmReplace).toBe(
            strategy === "replace" ? true : undefined
          );
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });
});
