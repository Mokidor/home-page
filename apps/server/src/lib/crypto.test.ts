import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import {
  constantTimeEqual,
  hashPassword,
  sha256,
  toHex,
  verifyPassword,
} from "./crypto";

const NUM_RUNS = 100;

// PBKDF2 100k × many runs is intentionally slow
const SLOW_TIMEOUT_MS = 180_000;

describe("crypto", () => {
  // Feature: beacon-web-mvp, Property 21: 密码哈希校验往返
  it(
    "Property 21: password hash round-trip — same password verifies, different does not",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 0, maxLength: 64 }),
          fc.string({ minLength: 1, maxLength: 64 }),
          fc.string({ minLength: 0, maxLength: 64 }),
          async (password, pepper, otherPassword) => {
            const { hash, salt } = await hashPassword(password, pepper);

            expect(salt).toMatch(/^[0-9a-f]{32}$/);
            expect(hash).toMatch(/^[0-9a-f]{64}$/);

            const ok = await verifyPassword(password, pepper, hash, salt);
            expect(ok).toBe(true);

            fc.pre(otherPassword !== password);
            const bad = await verifyPassword(otherPassword, pepper, hash, salt);
            expect(bad).toBe(false);
          },
        ),
        { numRuns: NUM_RUNS },
      );
    },
    SLOW_TIMEOUT_MS,
  );

  // Feature: beacon-web-mvp, Property 26: 常时比较正确性
  it("Property 26: constant-time equal iff same length and bytewise equal", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        if (a.length !== b.length) {
          expect(constantTimeEqual(a, b)).toBe(false);
        } else {
          expect(constantTimeEqual(a, b)).toBe(a === b);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("Property 26: equal-length byte strings match char-code equality", () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 0, maxLength: 64 }),
        fc.uint8Array({ minLength: 0, maxLength: 64 }),
        (a, b) => {
          const sa = String.fromCharCode(...a);
          const sb = String.fromCharCode(...b);
          if (a.length !== b.length) {
            expect(constantTimeEqual(sa, sb)).toBe(false);
          } else {
            let equal = true;
            for (let i = 0; i < a.length; i++) {
              if (a[i] !== b[i]) {
                equal = false;
                break;
              }
            }
            expect(constantTimeEqual(sa, sb)).toBe(equal);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("toHex / sha256 produce fixed-width lowercase hex digests", async () => {
    const digest = await sha256("beacon");
    const hex = toHex(digest);
    expect(hex).toMatch(/^[0-9a-f]{64}$/);
    expect(hex).toBe(toHex(new Uint8Array(digest)));
  });

  it("verifyPassword uses provided salt (not a fresh random salt)", async () => {
    const pepper = "test-pepper";
    const password = "correct-horse-battery";
    const { hash, salt } = await hashPassword(password, pepper);

    // Same salt must verify; inventing a different salt of same length must fail
    expect(await verifyPassword(password, pepper, hash, salt)).toBe(true);
    const otherSalt = "00".repeat(16);
    expect(otherSalt).not.toBe(salt);
    expect(await verifyPassword(password, pepper, hash, otherSalt)).toBe(false);
  });
});
