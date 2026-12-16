/**
 * Bootstrap ETag helpers (design §4.5).
 */

import { sha256, toHex } from "./crypto";

const textEncoder = new TextEncoder();

/** Final bootstrap JSON body (already guest-filtered and position-sorted). */
export type BootstrapEtagPayload = Record<string, unknown>;

/**
 * Stable ETag for bootstrap payload: sorted top-level keys -> SHA-256 -> quoted hex.
 * Same content => same ETag; any content difference => different ETag. R6 AC5.
 */
export async function computeBootstrapEtag(
  payload: BootstrapEtagPayload
): Promise<string> {
  const sortedKeys = Object.keys(payload).sort();
  const bytes = textEncoder.encode(JSON.stringify(payload, sortedKeys));
  const digest = await sha256(bytes);
  return `"${toHex(digest)}"`;
}
