import { describe, expect, it } from "vitest";
import * as fc from "fast-check";

import {
  GREETINGS,
  formatClock,
  formatClockFromDate,
  greetingForDate,
  greetingForHour,
  timeOfDay,
  type TimeOfDay,
} from "./format-time";

const NUM_RUNS = 100;

const hourArb = fc.integer({ min: 0, max: 23 });
const minuteArb = fc.integer({ min: 0, max: 59 });

function expectedBucket(hours: number): TimeOfDay {
  if (hours >= 5 && hours <= 11) return "morning";
  if (hours >= 12 && hours <= 17) return "afternoon";
  if (hours >= 18 && hours <= 22) return "evening";
  return "night";
}

describe("format-time", () => {
  // Feature: beacon-web-mvp, Property 42: 问候语分段映射
  it("Property 42: every local hour maps to exactly one greeting bucket with unique copy", () => {
    fc.assert(
      fc.property(hourArb, minuteArb, (hours, minutes) => {
        const bucket = timeOfDay(hours);
        expect(["morning", "afternoon", "evening", "night"]).toContain(bucket);
        expect(bucket).toBe(expectedBucket(hours));

        const greeting = greetingForHour(hours);
        expect(greeting).toBe(GREETINGS[bucket]);

        // Minutes do not change the hour-aligned bucket.
        void minutes;
        expect(greetingForHour(hours)).toBe(greeting);

        // Each bucket has a distinct greeting string.
        const all = Object.values(GREETINGS);
        expect(new Set(all).size).toBe(all.length);
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 42: 问候语分段映射
  it("Property 42: Date local hour matches greetingForHour", () => {
    fc.assert(
      fc.property(hourArb, minuteArb, (hours, minutes) => {
        // Fixed calendar day avoids DST edge cases for local getters.
        const date = new Date(2024, 5, 15, hours, minutes, 0, 0);
        expect(date.getHours()).toBe(hours);
        expect(greetingForDate(date)).toBe(greetingForHour(hours));
        expect(greetingForDate(date)).toBe(GREETINGS[expectedBucket(hours)]);
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 43: 时钟格式化
  it("Property 43: formatClock is zero-padded HH:MM matching hour:minute", () => {
    fc.assert(
      fc.property(hourArb, minuteArb, (hours, minutes) => {
        const display = formatClock(hours, minutes);
        expect(display).toMatch(/^\d{2}:\d{2}$/);
        const [hPart, mPart] = display.split(":");
        expect(Number(hPart)).toBe(hours);
        expect(Number(mPart)).toBe(minutes);
        expect(hPart).toBe(String(hours).padStart(2, "0"));
        expect(mPart).toBe(String(minutes).padStart(2, "0"));
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 43: 时钟格式化
  it("Property 43: formatClockFromDate uses local hour and minute", () => {
    fc.assert(
      fc.property(hourArb, minuteArb, (hours, minutes) => {
        const date = new Date(2024, 5, 15, hours, minutes, 30, 0);
        expect(formatClockFromDate(date)).toBe(formatClock(hours, minutes));
      }),
      { numRuns: NUM_RUNS }
    );
  });

  it("unit: bucket boundaries at 4/5, 11/12, 17/18, 22/23", () => {
    expect(timeOfDay(4)).toBe("night");
    expect(timeOfDay(5)).toBe("morning");
    expect(timeOfDay(11)).toBe("morning");
    expect(timeOfDay(12)).toBe("afternoon");
    expect(timeOfDay(17)).toBe("afternoon");
    expect(timeOfDay(18)).toBe("evening");
    expect(timeOfDay(22)).toBe("evening");
    expect(timeOfDay(23)).toBe("night");
    expect(timeOfDay(0)).toBe("night");
  });
});
