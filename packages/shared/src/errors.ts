/**
 * Unified API error codes (design.md §8.1).
 * Design lists 14 codes; tasks mention 15 — design is source of truth.
 */
export const ErrorCode = {
  VALIDATION_FAILED: "VALIDATION_FAILED",
  ORIGIN_MISMATCH: "ORIGIN_MISMATCH",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  UNAUTHORIZED: "UNAUTHORIZED",
  VISITOR_MODE_OFF: "VISITOR_MODE_OFF",
  NOT_FOUND: "NOT_FOUND",
  SLUG_CONFLICT: "SLUG_CONFLICT",
  BANG_CONFLICT: "BANG_CONFLICT",
  PARENT_NOT_FOUND: "PARENT_NOT_FOUND",
  MIN_COUNT_VIOLATION: "MIN_COUNT_VIOLATION",
  SETUP_ALREADY_DONE: "SETUP_ALREADY_DONE",
  RATE_LIMITED: "RATE_LIMITED",
  UNKNOWN_SETTINGS_KEY: "UNKNOWN_SETTINGS_KEY",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface ApiError {
  error: string;
  code: ErrorCode;
  issues?: Array<{ path: string; message: string }>;
}
