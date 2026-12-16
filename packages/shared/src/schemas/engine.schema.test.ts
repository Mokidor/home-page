import { describe, expect, it } from "vitest";

import {
  bangTokenSchema,
  createEngineSchema,
  updateEngineSchema,
} from "./engine.schema";

const validTemplate = "https://github.com/search?q={q}";

/** Parse helper: returns the normalized value or null when rejected. */
function norm(raw: string): string | null {
  const r = bangTokenSchema.safeParse(raw);
  return r.success ? r.data : null;
}

describe("bangTokenSchema normalization", () => {
  it("strips the leading ! users naturally type", () => {
    // Regression: a bang saved as "!gh" only matched "!!gh " in parseBang,
    // i.e. the engine was silently untriggerable.
    expect(norm("!gh")).toBe("gh");
    expect(norm("gh")).toBe("gh");
    expect(norm("!!gh")).toBe("gh");
    expect(norm("  !g  ")).toBe("g");
  });

  it("rejects empty and whitespace-only tokens", () => {
    expect(norm("")).toBeNull();
    expect(norm("!")).toBeNull();
    expect(norm("!!")).toBeNull();
    expect(norm("   ")).toBeNull();
  });

  it("rejects internal whitespace (parseBang splits on the first space)", () => {
    expect(norm("my engine")).toBeNull();
    expect(norm("!my engine")).toBeNull();
    expect(norm("a\tb")).toBeNull();
  });

  it("enforces a length ceiling", () => {
    expect(norm("a".repeat(32))).toBe("a".repeat(32));
    expect(norm("a".repeat(33))).toBeNull();
  });

  it("keeps non-ASCII tokens usable", () => {
    expect(norm("!百度")).toBe("百度");
  });
});

describe("createEngineSchema bang handling", () => {
  it("normalizes bang on create", () => {
    const r = createEngineSchema.safeParse({
      name: "GitHub",
      urlTemplate: validTemplate,
      bang: "!gh",
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.bang).toBe("gh");
  });

  it("still allows an explicitly null bang", () => {
    const r = createEngineSchema.safeParse({
      name: "NoBang",
      urlTemplate: validTemplate,
      bang: null,
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.bang).toBeNull();
  });

  it("rejects a bang that is only punctuation/space", () => {
    for (const bad of ["!", "  ", "a b"]) {
      const r = createEngineSchema.safeParse({
        name: "X",
        urlTemplate: validTemplate,
        bang: bad,
      });
      expect(r.success, `bang ${JSON.stringify(bad)} must be rejected`).toBe(false);
    }
  });

  it("normalizes bang on update too", () => {
    const r = updateEngineSchema.safeParse({ bang: "!npm" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.bang).toBe("npm");
  });
});
