import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import {
  HP_BACKDROP_DRIFT_DURATION,
  HP_DURATION_CSS,
  HP_DURATION_MS,
  HP_EASE_CSS,
  HP_REDUCED_MOTION_DURATION,
  backdropPlayState,
  effectiveDuration,
  isAllowedEasing,
  isAllowedUiDuration,
} from "./motion";

const NUM_RUNS = 100;
const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_SRC = join(__dirname, "..");

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkFiles(full, out);
    else if (/\.(css|ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

/** Explicit transition/animation property values (not delays alone). */
const TIMING_DECL_RE =
  /(?:^|[;\s{])((?:transition|animation)(?:-duration|-timing-function)?)\s*:\s*([^;{}]+)/gim;

// Only these complete background cycles are non-UI motion. Dialogs, controls
// and other declarations in the same stylesheet must still pass the scan.
const WEATHER_CSS = "features/weather/weather-effects.css";
const WEATHER_CYCLES = new Set([
  "hp-sun-rays 21s ease-in-out infinite alternate",
  "hp-meteor 15s linear 2s infinite",
  "hp-cloud-drift 45s ease-in-out infinite alternate",
  "hp-cloud-drift 31s ease-in-out infinite alternate-reverse",
  "hp-distant-lightning 14s ease-out 3s infinite",
]);

/** Durations that are not UI feedback ladder members (allowed exceptions). */
function isExemptDuration(value: string, prop: string, decl: string): boolean {
  const v = value.trim().toLowerCase().replace(/\s+/g, "");
  if (v === "0.01ms" || v === "0s" || v === "0ms") return true;
  // The theme backdrop drift period is fixed at 60s (design.md §6.5 / R25.5).
  if (/^\d+(\.\d+)?s$/.test(v)) {
    return (
      v === HP_BACKDROP_DRIFT_DURATION &&
      /drift/i.test(decl) &&
      /linear\s+infinite/i.test(decl)
    );
  }
  // Stagger step is delay, not a feedback duration token
  if (v === "20ms" && /stagger|delay|--hp-stagger/i.test(decl + prop)) {
    return true;
  }
  // transition: none / animation: none
  if (v === "none") return true;
  return false;
}

function extractDurations(decl: string): string[] {
  const out: string[] = [];
  const re = /((?:\d*\.)?\d+m?s)\b/gi;
  for (const m of decl.matchAll(re)) {
    out.push(m[1] ?? "");
  }
  return out.filter(Boolean);
}

function extractEasings(decl: string): string[] {
  const out: string[] = [];
  // Full cubic-bezier(...) or var(--hp-ease...)
  const complex =
    /cubic-bezier\s*\(\s*[^)]+\)|var\(\s*--hp-ease(?:\s*,[^)]+)?\s*\)/gi;
  for (const m of decl.matchAll(complex)) {
    out.push(m[0]);
  }
  // Named timing keywords only when not part of --hp-ease identifier
  // Match as whole tokens in the declaration (word boundaries that ignore hyphens carefully)
  const named = decl.match(
    /(?:^|[\s,])(linear|ease-in-out|ease-in|ease-out|ease)(?=[\s,;)]|$)/gi,
  );
  if (named) {
    for (const n of named) {
      out.push(n.trim());
    }
  }
  return out;
}

function collectFromSource(source: string, file: string): {
  durations: Array<{ value: string; prop: string; decl: string }>;
  easings: Array<{ value: string; prop: string; decl: string }>;
} {
  const durations: Array<{ value: string; prop: string; decl: string }> = [];
  const easings: Array<{ value: string; prop: string; decl: string }> = [];

  for (const match of source.matchAll(TIMING_DECL_RE)) {
    const prop = (match[1] ?? "").toLowerCase();
    const decl = match[2] ?? "";
    if (file === WEATHER_CSS && prop === "animation" && WEATHER_CYCLES.has(decl.trim())) {
      continue;
    }

    if (!prop.endsWith("-timing-function")) {
      for (const value of extractDurations(decl)) {
        durations.push({ value, prop, decl });
      }
    }
    // Easings from full transition/animation shorthands and timing-function
    if (
      prop === "transition" ||
      prop === "animation" ||
      prop.endsWith("-timing-function")
    ) {
      for (const value of extractEasings(decl)) {
        easings.push({ value, prop, decl });
      }
    }
  }

  return { durations, easings };
}

describe("motion tokens", () => {
  it("exports the three-tier duration ladder", () => {
    expect(HP_DURATION_MS).toEqual([150, 300, 600]);
    expect(HP_DURATION_CSS.fast).toBe("150ms");
    expect(HP_DURATION_CSS.base).toBe("300ms");
    expect(HP_DURATION_CSS.slow).toBe("600ms");
    expect(HP_EASE_CSS).toBe("cubic-bezier(0.16, 1, 0.3, 1)");
  });

  // Feature: beacon-web-mvp, Property 66: 动效 token 取值域合规
  it("Property 66: arbitrary ladder members are accepted; off-ladder rejected", () => {
    // Validates: Requirements 28.1, 28.2
    fc.assert(
      fc.property(fc.constantFrom(...HP_DURATION_MS), (ms) => {
        expect(isAllowedUiDuration(`${ms}ms`)).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );

    fc.assert(
      fc.property(
        fc
          .integer({ min: 1, max: 5000 })
          .filter((n) => !(HP_DURATION_MS as readonly number[]).includes(n)),
        (ms) => {
          expect(isAllowedUiDuration(`${ms}ms`)).toBe(false);
        },
      ),
      { numRuns: NUM_RUNS },
    );

    // R28.2: exactly one curve product-wide — every other easing is rejected.
    expect(isAllowedEasing(HP_EASE_CSS)).toBe(true);
    expect(isAllowedEasing("var(--hp-ease)")).toBe(true);
    expect(isAllowedEasing("ease-in-out")).toBe(false);
    expect(isAllowedEasing("cubic-bezier(0.4, 0, 0.2, 1)")).toBe(false);
    // The former "spring" second curve must stay rejected.
    expect(isAllowedEasing("cubic-bezier(0.34, 1.56, 0.64, 1)")).toBe(false);
    expect(isAllowedEasing("var(--hp-ease-spring)")).toBe(false);
  });

  // Feature: beacon-web-mvp, Property 66: 动效 token 取值域合规
  it("reads fractional seconds without treating .3s as 3s or .18s as 18s", () => {
    expect(extractDurations("opacity .3s, color .18s, width 300ms")).toEqual([".3s", ".18s", "300ms"]);
    expect(isAllowedUiDuration(".3s")).toBe(true);
    expect(isAllowedUiDuration(".18s")).toBe(false);
  });

  it("keeps UI motion in scope even next to a weather cycle", () => {
    const cycle = "animation: hp-meteor 15s linear 2s infinite;";
    const feedback = "transition: opacity .18s ease-out;";
    const { durations, easings } = collectFromSource(cycle + " " + feedback, WEATHER_CSS);
    expect(durations.map(d => d.value)).toEqual([".18s"]);
    expect(easings.map(e => e.value)).toEqual(["ease-out"]);
    expect(collectFromSource(cycle, "styles/layout.css").durations).toHaveLength(2);
  });

  it("Property 66: scanned product CSS/TS transition and animation tokens stay in domain", () => {
    // Validates: Requirements 28.1, 28.2
    const files = walkFiles(WEB_SRC);
    const violations: string[] = [];

    for (const file of files) {
      const rel = relative(WEB_SRC, file).replace(/\\/g, "/");
      if (rel === "lib/motion.ts") continue;
      const source = readFileSync(file, "utf8");
      const { durations, easings } = collectFromSource(source, rel);

      for (const { value, prop, decl } of durations) {
        if (isExemptDuration(value, prop, decl)) continue;
        if (!isAllowedUiDuration(value)) {
          violations.push(`${rel}: duration ${value} (${prop}: ${decl.trim()})`);
        }
      }

      for (const { value, prop, decl } of easings) {
        const e = value.trim().toLowerCase();
        // Backdrop continuous drift may use linear — only in its own declaration
        if (e === "linear" && /drift/i.test(decl) && /infinite/i.test(decl)) {
          continue;
        }
        if (!isAllowedEasing(value)) {
          violations.push(`${rel}: easing ${value} (${prop}: ${decl.trim()})`);
        }
      }
    }

    expect(violations, violations.join("\n")).toEqual([]);
  });

  // Feature: beacon-web-mvp, Property 67: reduced-motion 降级覆盖
  it("Property 67: any original duration becomes 0.01ms under reduce", () => {
    // Validates: Requirements 28.4
    const durationArb = fc.oneof(
      fc.constantFrom(...HP_DURATION_MS).map((ms) => `${ms}ms`),
      fc.constantFrom(HP_BACKDROP_DRIFT_DURATION, "1200ms", "75ms", "1s"),
    );

    fc.assert(
      fc.property(durationArb, fc.boolean(), (original, reduced) => {
        const effective = effectiveDuration(original, reduced);
        if (reduced) {
          expect(effective).toBe(HP_REDUCED_MOTION_DURATION);
          expect(backdropPlayState(true)).toBe("paused");
        } else {
          expect(effective).toBe(original.trim());
          expect(backdropPlayState(false)).toBe("running");
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 67: reduced-motion 降级覆盖
  it("disables both continuous weather layers under reduced motion", () => {
    const css = readFileSync(join(WEB_SRC, WEATHER_CSS), "utf8");
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.hp-weather-effects::before,\s*\.hp-weather-effects::after\s*\{[^}]*animation:\s*none\s*!important/,
    );
  });

  it("Property 67: motion.css carries global 0.01ms override and paused backdrop", () => {
    // Validates: Requirements 28.4
    const motionCss = readFileSync(
      join(WEB_SRC, "styles", "motion.css"),
      "utf8",
    );
    expect(motionCss).toMatch(/prefers-reduced-motion:\s*reduce/);
    expect(motionCss).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(motionCss).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
    expect(motionCss).toMatch(
      /\.hp-backdrop\s*\{[^}]*animation-play-state:\s*paused/s,
    );
  });
});
