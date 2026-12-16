/**
 * Clock formatting and four-bucket greeting map (pure).
 * Buckets: 05:00–11:59 / 12:00–17:59 / 18:00–22:59 / 23:00–04:59 (local time).
 * Requirements: 17.1, 17.2
 */

export type TimeOfDay = "morning" | "afternoon" | "evening" | "night";

/** Unique greeting copy per time-of-day bucket. */
export const GREETINGS: Readonly<Record<TimeOfDay, string>> = {
  morning: "早上好",
  afternoon: "下午好",
  evening: "晚上好",
  night: "夜深了",
} as const;

/**
 * Map local hour (0–23) to one of the four greeting buckets.
 * Boundaries are hour-aligned: morning starts at 05:00, etc.
 */
export function timeOfDay(hours: number): TimeOfDay {
  if (hours >= 5 && hours <= 11) return "morning";
  if (hours >= 12 && hours <= 17) return "afternoon";
  if (hours >= 18 && hours <= 22) return "evening";
  return "night";
}

/** Greeting string for a local hour. */
export function greetingForHour(hours: number): string {
  return GREETINGS[timeOfDay(hours)];
}

/**
 * Copy key for a local hour's greeting bucket (i18n path; zh values of
 * `greeting.*` match GREETINGS exactly). Components render `t(greetingKey(h))`.
 */
export function greetingKey(
  hours: number,
): `greeting.${TimeOfDay}` {
  return `greeting.${timeOfDay(hours)}`;
}

/** Greeting string for a Date using its local hour. */
export function greetingForDate(date: Date): string {
  return greetingForHour(date.getHours());
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Format local hour:minute as zero-padded `HH:MM`.
 * Does not include seconds.
 */
export function formatClock(hours: number, minutes: number): string {
  return `${pad2(hours)}:${pad2(minutes)}`;
}

/** Format a Date's local time as `HH:MM`. */
export function formatClockFromDate(date: Date): string {
  return formatClock(date.getHours(), date.getMinutes());
}
