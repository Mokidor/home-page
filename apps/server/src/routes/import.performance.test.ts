import fs from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

describe("import merge lookup complexity", () => {
  it("uses keyed lookups instead of scanning existing groups and links per item", () => {
    const source = fs.readFileSync(
      fileURLToPath(new URL("./import.ts", import.meta.url)),
      "utf8",
    );

    expect(source).not.toContain("existingGroups.find(");
    expect(source).not.toContain("existingLinks.find(");
  });
});
