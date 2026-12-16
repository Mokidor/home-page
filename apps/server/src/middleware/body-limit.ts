/**
 * Request body size limit — 1MB -> 413 PAYLOAD_TOO_LARGE (design §3.3, R29 AC3).
 * Must be registered before origin middleware (R29 AC6 / Property 71).
 *
 * Early-rejects oversized Content-Length (even when the body stream is absent),
 * then delegates to Hono bodyLimit for streamed / chunked bodies.
 */

import { bodyLimit } from "hono/body-limit";
import type { MiddlewareHandler } from "hono";
import { ErrorCode } from "@beacon/shared";

export const BODY_LIMIT_BYTES = 1024 * 1024; // 1MB

function payloadTooLarge(c: Parameters<MiddlewareHandler>[0]) {
  return c.json(
    { error: "请求体过大", code: ErrorCode.PAYLOAD_TOO_LARGE },
    413
  );
}

const honoBodyLimit = bodyLimit({
  maxSize: BODY_LIMIT_BYTES,
  onError: (c) => payloadTooLarge(c),
});

export const bodyLimitMiddleware: MiddlewareHandler = async (c, next) => {
  // Hono's bodyLimit skips when `request.body` is null; still honor Content-Length.
  const hasTransferEncoding = c.req.raw.headers.has("transfer-encoding");
  const cl = c.req.raw.headers.get("content-length");
  if (cl !== null && !hasTransferEncoding) {
    const contentLength = Number.parseInt(cl, 10);
    if (!Number.isNaN(contentLength) && contentLength > BODY_LIMIT_BYTES) {
      return payloadTooLarge(c);
    }
  }
  return honoBodyLimit(c, next);
};
