/**
 * SSRF guard for outbound wallpaper-resolve fetches (design §C, KD-34).
 *
 * Portable — NO `node:*` / DNS (must run on Workers too). It validates a URL
 * *string* before fetch: https-only, and reject IP-literal hosts in private /
 * reserved ranges plus known-internal hostnames (localhost, link-local,
 * cloud-metadata). This is the first place the app fetches remote content, so
 * the surface is bounded on purpose: the resolve route only reads small JSON
 * metadata and returns a URL — it never proxies arbitrary response bytes.
 *
 * Limitation (documented): without DNS resolution we cannot catch a public
 * hostname that resolves to a private IP (DNS rebinding). Acceptable given the
 * "metadata only, no byte proxy" model; revisit if the route ever proxies bytes.
 */

export interface UrlGuardResult {
  ok: boolean;
  /** Machine-readable reason when blocked (for logs / tests). */
  reason?: string;
}

/** Exact hostnames that must never be fetched. */
const BLOCKED_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata",
]);

/** Hostname suffixes that indicate an internal/loopback name. */
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

/** Parse a strict IPv4 literal into its 32-bit value, or null if not IPv4. */
export function parseIPv4(host: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const octets = m.slice(1, 5).map((s) => Number(s));
  if (octets.some((o) => o > 255)) return null;
  return (
    ((octets[0]! << 24) |
      (octets[1]! << 16) |
      (octets[2]! << 8) |
      octets[3]!) >>>
    0
  );
}

/** True when an IPv4 value falls in a private / reserved / non-routable range. */
export function isPrivateIPv4(value: number): boolean {
  const inRange = (base: string, prefix: number): boolean => {
    const baseVal = parseIPv4(base)!;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (value & mask) === (baseVal & mask);
  };
  return (
    inRange("0.0.0.0", 8) || // "this" network
    inRange("10.0.0.0", 8) || // private
    inRange("100.64.0.0", 10) || // CGNAT
    inRange("127.0.0.0", 8) || // loopback
    inRange("169.254.0.0", 16) || // link-local (incl. 169.254.169.254 metadata)
    inRange("172.16.0.0", 12) || // private
    inRange("192.0.0.0", 24) || // IETF protocol assignments
    inRange("192.0.2.0", 24) || // TEST-NET-1
    inRange("192.168.0.0", 16) || // private
    inRange("198.18.0.0", 15) || // benchmarking
    inRange("198.51.100.0", 24) || // TEST-NET-2
    inRange("203.0.113.0", 24) || // TEST-NET-3
    inRange("224.0.0.0", 4) || // multicast
    inRange("240.0.0.0", 4) // reserved (incl. 255.255.255.255)
  );
}

/**
 * True when a bracket-stripped IPv6 literal is loopback/unspecified/link-local/
 * ULA, or an IPv4-mapped address pointing at a private IPv4.
 */
export function isBlockedIPv6(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "::1" || h === "::") return true;

  // IPv4-mapped, dotted form (::ffff:a.b.c.d) — validate embedded IPv4.
  const dotted = /:((?:\d{1,3}\.){3}\d{1,3})$/.exec(h);
  if (dotted) {
    const v4 = parseIPv4(dotted[1]!);
    if (v4 !== null && isPrivateIPv4(v4)) return true;
  }

  // IPv4-mapped, canonical hex form (::ffff:HHHH:HHHH — how URL() serializes it).
  const hexMapped = /:ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);
  if (hexMapped) {
    const v4 =
      ((parseInt(hexMapped[1]!, 16) << 16) | parseInt(hexMapped[2]!, 16)) >>> 0;
    if (isPrivateIPv4(v4)) return true;
  }

  // Only treat as IPv6 if it actually looks like one (contains ':').
  if (!h.includes(":")) return false;
  const firstHextet = h.split(":")[0] ?? "";
  const head = parseInt(firstHextet || "0", 16);
  if (Number.isNaN(head)) return true; // malformed -> block
  if ((head & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((head & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  return false;
}

/**
 * Validate an outbound URL for the wallpaper-resolve fetch.
 * Returns { ok: true } only for https URLs whose host is not internal/reserved.
 */
export function checkFetchUrl(raw: string): UrlGuardResult {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid-url" };
  }
  if (url.protocol !== "https:") {
    return { ok: false, reason: "not-https" };
  }

  // Strip [] from IPv6 literals; lowercase for comparisons.
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host.length === 0) return { ok: false, reason: "empty-host" };

  if (BLOCKED_HOSTS.has(host)) return { ok: false, reason: "blocked-host" };
  for (const suffix of BLOCKED_SUFFIXES) {
    if (host.endsWith(suffix)) return { ok: false, reason: "blocked-host" };
  }

  const v4 = parseIPv4(host);
  if (v4 !== null) {
    return isPrivateIPv4(v4)
      ? { ok: false, reason: "private-ip" }
      : { ok: true };
  }

  if (host.includes(":")) {
    return isBlockedIPv6(host)
      ? { ok: false, reason: "private-ip" }
      : { ok: true };
  }

  return { ok: true };
}
