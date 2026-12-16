/**
 * Error boundary — unified {error, code}; never leak SQL or stack (design §8, R29 AC4).
 *
 * Hono's compose catches `instanceof Error` and routes them to `app.onError` before
 * outer middleware try/catch sees them. Register both:
 *   app.onError(errorHandler)
 *   app.use("*", errorBoundary)  // non-Error throws + pipeline slot
 */

import type { Context, ErrorHandler, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { ErrorCode } from "@beacon/shared";

function safeInternalJson(c: Context, status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 = 500) {
  return c.json(
    {
      error: "服务器内部错误",
      code: ErrorCode.INTERNAL_ERROR,
    },
    status
  );
}

/**
 * Map any thrown value to a safe JSON response. Never includes SQL text or stacks.
 */
export function toSafeErrorResponse(err: unknown, c: Context): Response | Promise<Response> {
  console.error(err);

  if (err instanceof HTTPException) {
    const res = err.getResponse();
    // Prefer a pre-built Response only when it already looks like our API shape.
    // Default HTTPException text bodies ("Internal Server Error") are not used.
    if (res) {
      const ct = res.headers.get("content-type") ?? "";
      if (ct.includes("application/json")) {
        return res;
      }
    }
    const status = err.status;
    if (
      status === 400 ||
      status === 401 ||
      status === 403 ||
      status === 404 ||
      status === 409 ||
      status === 413 ||
      status === 429 ||
      status === 500
    ) {
      return safeInternalJson(c, status);
    }
    return safeInternalJson(c, 500);
  }

  return safeInternalJson(c, 500);
}

/**
 * Hono `app.onError` handler — required for Error instances (compose intercepts them).
 */
export const errorHandler: ErrorHandler = (err, c) => toSafeErrorResponse(err, c);

/**
 * Middleware form of the error boundary (design §1.2 step [2]).
 * Catches non-Error throws that compose rethrows; Error throws go through errorHandler.
 */
export const errorBoundary: MiddlewareHandler = async (c, next) => {
  try {
    await next();
  } catch (err) {
    return toSafeErrorResponse(err, c);
  }
};
