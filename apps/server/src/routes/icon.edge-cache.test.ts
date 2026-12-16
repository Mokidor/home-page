/**
 * Per-colo Cache API tier in /api/icon.
 *
 * Why this exists: the route's only cache used to be an in-process Map, which is
 * close to useless on Workers — isolates are short-lived and not shared across
 * colos, so nearly every request missed and re-fetched upstream. The Cache API
 * (`caches.default`) survives isolate recycling, so these tests assert that a
 * second isolate serves from the edge WITHOUT touching an upstream.
 *
 * The suite installs a minimal in-memory `caches.default` stub, because the Node
 * test runtime has no Cache API at all (which is also why the route must tolerate
 * its absence — covered by the last case here).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppDeps } from "../app";
import { iconRoutes, resetIconCache } from "./icon";

const deps = {} as AppDeps;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function imageResponse(): Response {
  return new Response(PNG, {
    status: 200,
    headers: { "content-type": "image/png" },
  });
}

/** Minimal Cache API stub: keyed by request URL, stores cloned responses. */
class StubCache {
  store = new Map<string, { body: ArrayBuffer; headers: Headers }>();
  putCalls = 0;
  matchCalls = 0;

  async match(req: Request): Promise<Response | undefined> {
    this.matchCalls++;
    const hit = this.store.get(req.url);
    if (!hit) return undefined;
    return new Response(hit.body, { status: 200, headers: hit.headers });
  }

  async put(req: Request, res: Response): Promise<void> {
    this.putCalls++;
    this.store.set(req.url, {
      body: await res.arrayBuffer(),
      headers: new Headers(res.headers),
    });
  }
}

let stub: StubCache;
const globalWithCaches = globalThis as { caches?: unknown };
let hadCaches = false;
let originalCaches: unknown;

beforeEach(() => {
  resetIconCache();
  stub = new StubCache();
  hadCaches = "caches" in globalWithCaches;
  originalCaches = globalWithCaches.caches;
  globalWithCaches.caches = { default: stub };
});

afterEach(() => {
  if (hadCaches) globalWithCaches.caches = originalCaches;
  else delete globalWithCaches.caches;
  resetIconCache();
});

describe("/api/icon per-colo cache", () => {
  it("stores a fetched icon in the edge cache", async () => {
    const fetchImpl = vi.fn(async () => imageResponse());
    const app = iconRoutes(deps, fetchImpl as unknown as typeof fetch);

    const res = await app.request("/?domain=example.com&sz=64");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Icon-Cache")).toBe("miss");
    expect(stub.putCalls).toBe(1);
  });

  it("a FRESH isolate serves from the edge without any upstream fetch", async () => {
    const firstFetch = vi.fn(async () => imageResponse());
    await iconRoutes(deps, firstFetch as unknown as typeof fetch).request(
      "/?domain=example.com&sz=64",
    );
    expect(firstFetch).toHaveBeenCalled();

    // Simulate isolate recycling: in-process memo gone, edge cache retained.
    resetIconCache();

    const secondFetch = vi.fn(async () => imageResponse());
    const res = await iconRoutes(deps, secondFetch as unknown as typeof fetch).request(
      "/?domain=example.com&sz=64",
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Icon-Cache")).toBe("edge");
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    // The whole point: zero upstream traffic on the new isolate.
    expect(secondFetch).not.toHaveBeenCalled();
  });

  it("an edge hit re-warms the in-process tier (no second edge read)", async () => {
    const f1 = vi.fn(async () => imageResponse());
    await iconRoutes(deps, f1 as unknown as typeof fetch).request("/?domain=example.com&sz=64");
    resetIconCache();

    const f2 = vi.fn(async () => imageResponse());
    const app = iconRoutes(deps, f2 as unknown as typeof fetch);
    const a = await app.request("/?domain=example.com&sz=64");
    const matchesAfterFirst = stub.matchCalls;
    const b = await app.request("/?domain=example.com&sz=64");

    expect(a.headers.get("X-Icon-Cache")).toBe("edge");
    expect(b.headers.get("X-Icon-Cache")).toBe("hit");
    // Second request answered from L1, so no extra Cache API read.
    expect(stub.matchCalls).toBe(matchesAfterFirst);
    expect(f2).not.toHaveBeenCalled();
  });

  it("different sizes are cached separately", async () => {
    const fetchImpl = vi.fn(async () => imageResponse());
    const app = iconRoutes(deps, fetchImpl as unknown as typeof fetch);
    await app.request("/?domain=example.com&sz=64");
    await app.request("/?domain=example.com&sz=32");
    expect(stub.store.size).toBe(2);
  });

  it("query-param noise does not split the cache key", async () => {
    const f1 = vi.fn(async () => imageResponse());
    await iconRoutes(deps, f1 as unknown as typeof fetch).request(
      "/?domain=example.com&sz=64",
    );
    resetIconCache();

    // Same domain+size, different raw query shape -> must still be an edge hit.
    const f2 = vi.fn(async () => imageResponse());
    const res = await iconRoutes(deps, f2 as unknown as typeof fetch).request(
      "/?sz=64&domain=example.com&cachebust=1",
    );
    expect(res.headers.get("X-Icon-Cache")).toBe("edge");
    expect(f2).not.toHaveBeenCalled();
  });

  it("FAILURES are not written to the edge cache", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 404 }));
    const res = await iconRoutes(deps, fetchImpl as unknown as typeof fetch).request(
      "/?domain=example.com&sz=64",
    );
    expect(res.status).toBe(502);
    // A day-long negative entry would outlive a transient provider outage.
    expect(stub.putCalls).toBe(0);
    expect(stub.store.size).toBe(0);
  });

  it("a throwing cache never fails the request", async () => {
    globalWithCaches.caches = {
      default: {
        match: async () => {
          throw new Error("cache exploded");
        },
        put: async () => {
          throw new Error("cache exploded");
        },
      },
    };

    const fetchImpl = vi.fn(async () => imageResponse());
    const res = await iconRoutes(deps, fetchImpl as unknown as typeof fetch).request(
      "/?domain=example.com&sz=64",
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Icon-Cache")).toBe("miss");
  });

  it("works with NO Cache API at all (bare Node / tests)", async () => {
    delete globalWithCaches.caches;

    const fetchImpl = vi.fn(async () => imageResponse());
    const app = iconRoutes(deps, fetchImpl as unknown as typeof fetch);
    const a = await app.request("/?domain=example.com&sz=64");
    const b = await app.request("/?domain=example.com&sz=64");

    expect(a.headers.get("X-Icon-Cache")).toBe("miss");
    // In-process tier still memoises within the isolate.
    expect(b.headers.get("X-Icon-Cache")).toBe("hit");
    expect(fetchImpl).toHaveBeenCalledTimes(3); // one race of 3 upstreams
  });
});
