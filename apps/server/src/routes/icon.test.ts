import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppDeps } from "../app";
import {
  clampIconSize,
  iconRoutes,
  resetIconCache,
  sanitizeIconDomain,
} from "./icon";

const deps = {} as AppDeps;

// The proxy memoises per hostname at module scope; without this, one case's
// cached result would satisfy the next case and hide real upstream behaviour.
beforeEach(() => {
  resetIconCache();
});

function makeApp(fetchImpl: unknown) {
  return iconRoutes(deps, fetchImpl as typeof fetch);
}

function pngResponse(bytes: number, contentType = "image/png"): Response {
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: { "content-type": contentType },
  });
}

describe("icon proxy helpers", () => {
  it("sanitizeIconDomain accepts hostnames, rejects junk", () => {
    expect(sanitizeIconDomain("example.com")).toBe("example.com");
    expect(sanitizeIconDomain("Sub.Example.COM")).toBe("sub.example.com");
    expect(sanitizeIconDomain("a-b.c-d.io")).toBe("a-b.c-d.io");
    expect(sanitizeIconDomain(undefined)).toBeNull();
    expect(sanitizeIconDomain("")).toBeNull();
    expect(sanitizeIconDomain("exa mple.com")).toBeNull();
    expect(sanitizeIconDomain("example.com/path")).toBeNull();
    expect(sanitizeIconDomain("user@example.com")).toBeNull();
    expect(sanitizeIconDomain("-bad.com")).toBeNull();
    expect(sanitizeIconDomain("a".repeat(300))).toBeNull();
  });

  it("clampIconSize clamps to 16..256 with 64 default", () => {
    expect(clampIconSize("64")).toBe(64);
    expect(clampIconSize("16")).toBe(16);
    expect(clampIconSize("256")).toBe(256);
    expect(clampIconSize("8")).toBe(64);
    expect(clampIconSize("512")).toBe(64);
    expect(clampIconSize("x")).toBe(64);
    expect(clampIconSize(undefined)).toBe(64);
  });
});

describe("GET /api/icon", () => {
  it("400 on missing/invalid domain without fetching", async () => {
    const fetchImpl = vi.fn();
    expect((await makeApp(fetchImpl).request("/")).status).toBe(400);
    expect(
      (await makeApp(fetchImpl).request("/?domain=bad host")).status,
    ).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("races upstreams and returns the first success with cache headers", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL) => pngResponse(128));
    const res = await makeApp(fetchImpl).request("/?domain=Example.COM&sz=32");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
    expect(res.headers.get("x-icon-cache")).toBe("miss");
    expect((await res.arrayBuffer()).byteLength).toBe(128);

    // All upstreams fire together — latency is the fastest success, not the sum
    // of the failures (the sequential version cost ~6s on a blocked network).
    const called = fetchImpl.mock.calls.map((c) => String(c[0]));
    expect(called).toHaveLength(3);
    expect(called).toContain("https://example.com/favicon.ico");
    expect(called).toContain("https://icons.duckduckgo.com/ip3/example.com.ico");
    expect(called).toContain(
      "https://www.google.com/s2/favicons?domain=example.com&sz=32",
    );
    // DDG's ip3 endpoint 404s when a query string is appended.
    expect(
      called.find((u) => u.includes("duckduckgo")),
    ).not.toContain("?");
  });

  it("still succeeds when only one upstream works", async () => {
    const fetchImpl = vi.fn(async (url: string | URL) =>
      String(url).includes("duckduckgo")
        ? pngResponse(64)
        : new Response("", { status: 404 }),
    );
    const res = await makeApp(fetchImpl).request("/?domain=example.com&sz=32");
    expect(res.status).toBe(200);
    expect((await res.arrayBuffer()).byteLength).toBe(64);
  });

  it("502s only after every upstream fails", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 500 }));
    const res = await makeApp(fetchImpl).request("/?domain=example.com");
    expect(res.status).toBe(502);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("memoises successes so a repeat request makes no upstream calls", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL) => pngResponse(96));
    const app = makeApp(fetchImpl);

    const first = await app.request("/?domain=cached.example&sz=32");
    expect(first.status).toBe(200);
    expect(first.headers.get("x-icon-cache")).toBe("miss");
    const callsAfterFirst = fetchImpl.mock.calls.length;

    const second = await app.request("/?domain=cached.example&sz=32");
    expect(second.status).toBe(200);
    expect(second.headers.get("x-icon-cache")).toBe("hit");
    expect((await second.arrayBuffer()).byteLength).toBe(96);
    // No further upstream traffic for the cached hostname.
    expect(fetchImpl.mock.calls).toHaveLength(callsAfterFirst);
  });

  it("negative-caches failures so a dead provider is not retried per request", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 503 }));
    const app = makeApp(fetchImpl);

    expect((await app.request("/?domain=dead.example")).status).toBe(502);
    const callsAfterFirst = fetchImpl.mock.calls.length;
    expect(callsAfterFirst).toBe(3);

    expect((await app.request("/?domain=dead.example")).status).toBe(502);
    expect(fetchImpl.mock.calls).toHaveLength(callsAfterFirst);
  });

  it("502 on non-image content-type", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response("<html/>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );
    const res = await makeApp(fetchImpl).request("/?domain=example.com");
    expect(res.status).toBe(502);
  });

  it("502 on oversized body", async () => {
    const fetchImpl = vi.fn(async () => pngResponse(256 * 1024 + 1));
    const res = await makeApp(fetchImpl).request("/?domain=example.com");
    expect(res.status).toBe(502);
  });

  it("502 on upstream failure/throw", async () => {
    const failing = vi.fn(async () => new Response("", { status: 404 }));
    expect(
      (await makeApp(failing).request("/?domain=example.com")).status,
    ).toBe(502);

    const throwing = vi.fn(async () => {
      throw new Error("boom");
    });
    expect(
      (await makeApp(throwing).request("/?domain=example.com")).status,
    ).toBe(502);
  });

  it("prefers higher-resolution PNG over tiny 16x16 icon when sz >= 128", async () => {
    const makePng = (width: number, height: number): ArrayBuffer => {
      const ab = new ArrayBuffer(24);
      const buf = new Uint8Array(ab);
      buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
      const view = new DataView(ab);
      view.setUint32(16, width);
      view.setUint32(20, height);
      return ab;
    };
    const tiny = makePng(16, 16);
    const hd = makePng(256, 256);
    const fetchImpl = vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes("google.com/s2/favicons")) {
        return new Response(hd, { status: 200, headers: { "content-type": "image/png" } });
      }
      return new Response(tiny, { status: 200, headers: { "content-type": "image/png" } });
    });

    const res = await makeApp(fetchImpl).request("/?domain=sharp.example&sz=256");
    expect(res.status).toBe(200);
    const out = await res.arrayBuffer();
    expect(new DataView(out).getUint32(16)).toBe(256);
  });
});
