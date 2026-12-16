import { describe, expect, it } from "vitest";
import {
  EXPORT_FORMAT,
  EXPORT_SCHEMA_VERSION,
  IMPORT_SOFT_LIMITS,
  exportBundleSchema,
  importRequestSchema,
  normalizeEngineDefaults,
} from "./export.schema";

function makeValidBundle(overrides: Record<string, unknown> = {}) {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_SCHEMA_VERSION,
    exportedAt: 1750000000000,
    data: {
      pages: [
        { id: 1, slug: "home", name: "Home", icon: null, position: 1024, isPrivate: false },
      ],
      groups: [
        { id: 1, pageId: 1, name: "Common", icon: null, position: 1024, collapsed: false },
      ],
      links: [
        {
          id: 1,
          groupId: 1,
          title: "Example",
          url: "https://example.com",
          description: null,
          iconType: "favicon",
          iconValue: null,
          accent: null,
          size: "1x",
          position: 1024,
        },
      ],
    },
    ...overrides,
  };
}

describe("exportBundleSchema", () => {
  it("accepts a valid tree bundle", () => {
    const r = exportBundleSchema.safeParse(makeValidBundle());
    expect(r.success).toBe(true);
  });

  it("accepts bundle with optional engines and settings", () => {
    const bundle = makeValidBundle({
      data: {
        ...makeValidBundle().data,
        engines: [
          {
            id: 1,
            name: "Google",
            urlTemplate: "https://www.google.com/search?q={q}",
            bang: "g",
            suggestKind: "google",
            icon: null,
            position: 1024,
            isDefault: true,
          },
        ],
        settings: { preset: "aperture" },
      },
    });
    const r = exportBundleSchema.safeParse(bundle);
    expect(r.success).toBe(true);
  });

  it("rejects wrong format literal", () => {
    const r = exportBundleSchema.safeParse(makeValidBundle({ format: "wrong" }));
    expect(r.success).toBe(false);
  });

  it("rejects wrong version", () => {
    const r = exportBundleSchema.safeParse(makeValidBundle({ version: 99 }));
    expect(r.success).toBe(false);
  });

  it("rejects invalid link url", () => {
    const bundle = makeValidBundle();
    bundle.data.links[0]!.url = "not-a-url";
    const r = exportBundleSchema.safeParse(bundle);
    expect(r.success).toBe(false);
  });
});

describe("importRequestSchema", () => {
  it("accepts merge with default include", () => {
    const r = importRequestSchema.safeParse({ bundle: makeValidBundle() });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.strategy).toBe("merge");
      expect(r.data.include).toEqual(["tree"]);
    }
  });

  it("accepts replace with confirmReplace: true", () => {
    const r = importRequestSchema.safeParse({
      bundle: makeValidBundle(),
      strategy: "replace",
      include: ["tree"],
      confirmReplace: true,
    });
    expect(r.success).toBe(true);
  });

  it("rejects replace without confirmReplace", () => {
    const r = importRequestSchema.safeParse({
      bundle: makeValidBundle(),
      strategy: "replace",
      include: ["tree"],
    });
    expect(r.success).toBe(false);
  });

  it("rejects tree import with zero pages", () => {
    const bundle = makeValidBundle();
    bundle.data.pages = [];
    const r = importRequestSchema.safeParse({
      bundle,
      strategy: "merge",
      include: ["tree"],
    });
    expect(r.success).toBe(false);
  });

  it("allows zero pages when include does not contain tree", () => {
    const bundle = makeValidBundle();
    bundle.data.pages = [];
    const r = importRequestSchema.safeParse({
      bundle,
      strategy: "merge",
      include: ["settings"],
    });
    expect(r.success).toBe(true);
  });

  it("rejects empty include array", () => {
    const r = importRequestSchema.safeParse({
      bundle: makeValidBundle(),
      include: [],
    });
    expect(r.success).toBe(false);
  });

  it("rejects duplicate entity ids before import mappings can be overwritten", () => {
    const bundle = makeValidBundle();
    bundle.data.pages.push({ ...bundle.data.pages[0]!, slug: "other" });

    const r = importRequestSchema.safeParse({
      bundle,
      strategy: "merge",
      include: ["tree"],
    });

    expect(r.success).toBe(false);
  });

  it("rejects duplicate non-null engine bangs before mutation", () => {
    const bundle = makeValidBundle({
      data: {
        ...makeValidBundle().data,
        engines: [
          {
            id: 1,
            name: "First",
            urlTemplate: "https://example.com/first?q={q}",
            bang: "dup",
            suggestKind: null,
            icon: null,
            position: 1024,
            isDefault: true,
          },
          {
            id: 2,
            name: "Second",
            urlTemplate: "https://example.com/second?q={q}",
            bang: "dup",
            suggestKind: null,
            icon: null,
            position: 2048,
            isDefault: false,
          },
        ],
      },
    });

    const r = importRequestSchema.safeParse({
      bundle,
      strategy: "replace",
      include: ["engines"],
      confirmReplace: true,
    });

    expect(r.success).toBe(false);
  });
});

describe("IMPORT_SOFT_LIMITS", () => {
  it("has expected values", () => {
    expect(IMPORT_SOFT_LIMITS).toEqual({
      pages: 40,
      groups: 120,
      links: 600,
      engines: 32,
    });
  });
});

describe("normalizeEngineDefaults", () => {
  it("returns an empty array when no engines are provided", () => {
    expect(normalizeEngineDefaults([])).toEqual([]);
  });

  it("keeps single default unchanged", () => {
    const engines = [
      { position: 1, isDefault: true },
      { position: 2, isDefault: false },
    ];
    const result = normalizeEngineDefaults(engines);
    expect(result[0]!.isDefault).toBe(true);
    expect(result[1]!.isDefault).toBe(false);
  });

  it("keeps first default when multiple exist", () => {
    const engines = [
      { position: 1, isDefault: true },
      { position: 2, isDefault: true },
      { position: 3, isDefault: true },
    ];
    const result = normalizeEngineDefaults(engines);
    expect(result.filter((e) => e.isDefault)).toHaveLength(1);
    expect(result[0]!.isDefault).toBe(true);
    expect(result[1]!.isDefault).toBe(false);
    expect(result[2]!.isDefault).toBe(false);
  });

  it("assigns default to lowest position when none exist", () => {
    const engines = [
      { position: 3, isDefault: false },
      { position: 1, isDefault: false },
      { position: 2, isDefault: false },
    ];
    const result = normalizeEngineDefaults(engines);
    expect(result.filter((e) => e.isDefault)).toHaveLength(1);
    // position 1 is at index 1 in the array
    expect(result[1]!.isDefault).toBe(true);
  });

  it("handles undefined isDefault as false", () => {
    const engines: { position: number; isDefault?: boolean }[] = [
      { position: 2 },
      { position: 1 },
    ];
    const result = normalizeEngineDefaults(engines);
    expect(result.filter((e) => e.isDefault)).toHaveLength(1);
    expect(result[1]!.isDefault).toBe(true);
  });

  it("does not mutate input", () => {
    const engines = [
      { position: 1, isDefault: true },
      { position: 2, isDefault: true },
    ];
    normalizeEngineDefaults(engines);
    expect(engines[1]!.isDefault).toBe(true);
  });
});
