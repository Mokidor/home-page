/**
 * Pure helpers for login / setup error messages (R9 / R10).
 * 401 wrong password; 429 lockout with remaining seconds.
 */

import { ApiClientError } from "../../api/client";
import { t } from "../../copy";

export type LoginErrorInfo = {
  status: number;
  message: string;
  retryAfter: number | null;
};

/** Parse Retry-After header value into non-negative whole seconds. */
export function parseRetryAfterSeconds(value: string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.ceil(n);
}

/**
 * Format user-visible login failure copy.
 * 429 includes remaining lockout seconds when known.
 */
export function formatLoginError(info: LoginErrorInfo): string {
  if (info.status === 429) {
    const sec = info.retryAfter;
    if (sec != null && sec > 0) {
      return t("login.rateLimitedSeconds", { sec });
    }
    return info.message || t("login.rateLimited");
  }
  if (info.status === 401) {
    return info.message || t("login.wrongPassword");
  }
  return info.message || t("login.failed");
}

/** Map thrown errors (ApiClientError / LoginApiError / unknown) to display text. */
export function loginErrorFromUnknown(err: unknown): string {
  if (err instanceof LoginApiError) {
    return formatLoginError({
      status: err.status,
      message: err.body.error,
      retryAfter: err.retryAfter,
    });
  }
  if (err instanceof ApiClientError) {
    return formatLoginError({
      status: err.status,
      message: err.body.error,
      retryAfter: null,
    });
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return t("login.failed");
}

/** Error thrown by auth-api login when status is non-2xx (carries Retry-After). */
export class LoginApiError extends Error {
  readonly status: number;
  readonly body: { error: string; code: string };
  readonly retryAfter: number | null;

  constructor(
    status: number,
    body: { error: string; code: string },
    retryAfter: number | null,
  ) {
    super(body.error);
    this.name = "LoginApiError";
    this.status = status;
    this.body = body;
    this.retryAfter = retryAfter;
  }
}
