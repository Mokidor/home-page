import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Group, Link } from "@beacon/shared";

import { GroupSection } from "../features/groups/GroupSection";
import {
  HP_STAGGER_LAST_INDEX,
  HP_STAGGER_MAX_CARDS,
  HP_STAGGER_STEP_MS,
  participatesInStagger,
  staggerDelayLadder,
  staggerDelayMs,
  staggerIndexFor,
  staggerParticipantCount,
} from "./stagger";

const NUM_RUNS = 100;
const now = 1_700_000_000_000;

function makeGroup(id: number): Group {
  return {
    id,
    pageId: 1,
    name: `group-${id}`,
    icon: null,
    position: id * 1024,
    collapsed: false,
    createdAt: now,
    updatedAt: now,
  };
}

function makeLinks(groupId: number, count: number, idBase: number): Link[] {
  return Array.from({ length: count }, (_, i) => ({
    id: idBase + i,
    groupId,
    title: `link-${idBase + i}`,
    url: `https://example.com/${idBase + i}`,
    description: null,
    iconType: "favicon" as const,
    iconValue: null,
    accent: null,
    size: "1x" as const,
    position: (i + 1) * 1024,
    createdAt: now,
    updatedAt: now,
  }));
}

/**
 * Render a whole page worth of groups the way PageRoute does: staggerBase is
 * the running count of cards rendered by previous groups (page-global index).
 */
function renderPage(groupSizes: readonly number[]): string {
  let base = 0;
  let idBase = 1;
  const parts: string[] = [];

  for (const [index, size] of groupSizes.entries()) {
    const group = makeGroup(index + 1);
    const links = makeLinks(group.id, size, idBase);
    parts.push(
      renderToStaticMarkup(
        createElement(GroupSection, { group, links, staggerBase: base }),
      ),
    );
    base += size;
    idBase += size;
  }

  return parts.join("");
}

function countStaggerItems(markup: string): number {
  return markup.split("hp-stagger-item").length - 1;
}

function staggerIndicesIn(markup: string): number[] {
  return [...markup.matchAll(/--stagger-index:\s*(\d+)/g)].map((m) =>
    Number(m[1]),
  );
}

describe("stagger entrance cap", () => {
  it("exposes a 20ms step and a 12-card cap", () => {
    expect(HP_STAGGER_MAX_CARDS).toBe(12);
    expect(HP_STAGGER_STEP_MS).toBe(20);
    expect(HP_STAGGER_LAST_INDEX).toBe(11);
  });

  it("delay ladder has exactly 12 tiers, 0ms..220ms", () => {
    const ladder = staggerDelayLadder();
    expect(ladder).toHaveLength(12);
    expect(ladder[0]).toBe(0);
    expect(ladder.at(-1)).toBe(220);
    expect(new Set(ladder).size).toBe(12);
  });

  // Feature: beacon-web-mvp, Property 45: Stagger 入场数量封顶
  it("Property 45: participant count equals min(N, 12) for any N", () => {
    // Validates: Requirements 17.8
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 500 }), (n) => {
        const participants = Array.from({ length: n }, (_, i) => i).filter(
          participatesInStagger,
        );
        expect(participants).toHaveLength(Math.min(n, HP_STAGGER_MAX_CARDS));
        expect(staggerParticipantCount(n)).toBe(
          Math.min(n, HP_STAGGER_MAX_CARDS),
        );
        // Delays stay inside the 12-tier ladder.
        for (const i of participants) {
          expect(staggerDelayMs(i)).toBe(i * HP_STAGGER_STEP_MS);
          expect(staggerDelayMs(i)).toBeLessThanOrEqual(220);
        }
        // Past the cap there is no tier at all (no entrance animation).
        if (n > HP_STAGGER_MAX_CARDS) {
          expect(staggerIndexFor(HP_STAGGER_MAX_CARDS)).toBeNull();
          expect(staggerIndexFor(n - 1)).toBeNull();
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 45: Stagger 入场数量封顶
  it("Property 45: rendered pages animate exactly min(N, 12) cards across groups", () => {
    // Validates: Requirements 17.8
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 9 }), {
          minLength: 1,
          maxLength: 5,
        }),
        (groupSizes) => {
          const total = groupSizes.reduce((a, b) => a + b, 0);
          const markup = renderPage(groupSizes);

          expect(countStaggerItems(markup)).toBe(
            Math.min(total, HP_STAGGER_MAX_CARDS),
          );

          const indices = staggerIndicesIn(markup);
          expect(indices).toEqual(
            Array.from(
              { length: Math.min(total, HP_STAGGER_MAX_CARDS) },
              (_, i) => i,
            ),
          );
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("13th card and beyond carry no entrance animation", () => {
    const markup = renderPage([20]);
    expect(countStaggerItems(markup)).toBe(12);
    expect(staggerIndicesIn(markup)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    // 20 cards rendered, only 12 animated
    expect(markup.split("hp-card-shell").length - 1).toBe(20);
  });

  it("CSS clamps the ladder to 12 tiers even if an index leaks through", async () => {
    const { readFileSync } = await import("node:fs");
    const { dirname, join } = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const here = dirname(fileURLToPath(import.meta.url));
    const css = readFileSync(join(here, "..", "styles", "contract.css"), "utf8");

    expect(css).toContain("--hp-stagger-step: 20ms;");
    expect(css).toContain("--hp-stagger-max: 12;");
    // Clamp target is the last tier (max - 1), not the count itself.
    expect(css).toMatch(
      /min\(\s*var\(--stagger-index,\s*0\),\s*calc\(var\(--hp-stagger-max\)\s*-\s*1\)\s*\)/,
    );
  });
});
