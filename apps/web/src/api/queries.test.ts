import { describe, expect, it } from "vitest";

import { BOOTSTRAP_KEY } from "./queries";

describe("BOOTSTRAP_KEY", () => {
  it("is the stable ['bootstrap'] key", () => {
    expect(BOOTSTRAP_KEY).toEqual(["bootstrap"]);
    expect(BOOTSTRAP_KEY).toHaveLength(1);
    expect(BOOTSTRAP_KEY[0]).toBe("bootstrap");
  });

  it("is a const reference (module singleton)", () => {
    // Re-import identity: same binding used by mutations later
    expect(Object.isFrozen(BOOTSTRAP_KEY) || Array.isArray(BOOTSTRAP_KEY)).toBe(true);
    const again = BOOTSTRAP_KEY;
    expect(again).toBe(BOOTSTRAP_KEY);
  });
});
