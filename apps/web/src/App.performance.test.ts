import fs from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

describe("App bootstrap subscription", () => {
  it("does not create an unused top-level bootstrap query observer", () => {
    const source = fs.readFileSync(
      fileURLToPath(new URL("./App.tsx", import.meta.url)),
      "utf8",
    );

    expect(source).not.toMatch(/^\s*useBootstrapQuery\(\);\s*$/m);
  });
});
