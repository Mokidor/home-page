/**
 * Redirect handling in the wallpaper resolve route.
 *
 * Regression: the route used `redirect: "error"`, so ANY 3xx made the wallpaper
 * unresolvable. Bing regionally redirects HPImageArchive depending on the edge
 * colo the Worker exits from, which is why production returned 502 while the
 * same URL resolved fine from a local client. Redirects are now followed
 * manually with `checkFetchUrl` re-run on every hop, so the SSRF property is
 * preserved: a redirect toward a private target must still be refused.
 */

import { describe, expect, it, vi } from "vitest";

import type { AppDeps } from "../app";
import { wallpaperRoutes } from "./wallpaper";

const deps = {} as AppDeps;
const makeApp = (fetchImpl: unknown) =>
  wallpaperRoutes(deps, fetchImpl as typeof fetch);
const q = (u: string) => encodeURIComponent(u);

const BING_JSON = { images: [{ urlbase: "/th?id=OHR.Test" }] };

function redirectTo(location: string, status = 302): Response {
  return new Response(null, { status, headers: { location } });
}

function bingJson(): Response {
  return new Response(JSON.stringify(BING_JSON), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("wallpaper resolve — redirects", () => {
  it("follows a single https redirect and resolves the image", async () => {
    const seen: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      seen.push(url);
      if (seen.length === 1) {
        return redirectTo("https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=en-US&cc=us");
      }
      return bingJson();
    });

    const res = await makeApp(fetchImpl).request("/resolve?source=bing&idx=0");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      imageUrl: "https://www.bing.com/th?id=OHR.Test_UHD.jpg",
    });
    expect(seen).toHaveLength(2);
  });

  it("resolves a relative Location against the current URL", async () => {
    const seen: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      seen.push(url);
      if (seen.length === 1) return redirectTo("/HPImageArchive.aspx?format=js&idx=0&n=1");
      return bingJson();
    });

    const res = await makeApp(fetchImpl).request("/resolve?source=bing&idx=0");
    expect(res.status).toBe(200);
    expect(seen[1]).toBe("https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1");
  });

  it("REFUSES a redirect to a private target (SSRF preserved)", async () => {
    const seen: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      seen.push(url);
      return redirectTo("http://169.254.169.254/latest/meta-data/");
    });

    const res = await makeApp(fetchImpl).request("/resolve?source=bing&idx=0");
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/^blocked:/);
    // The metadata address must never have been requested.
    expect(seen).toHaveLength(1);
  });

  it("REFUSES a redirect to localhost", async () => {
    const fetchImpl = vi.fn(async () => redirectTo("https://localhost:8080/admin"));
    const res = await makeApp(fetchImpl).request("/resolve?source=bing&idx=0");
    expect(res.status).toBe(400);
  });

  it("caps redirect chains instead of looping forever", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls++;
      return redirectTo(`https://www.bing.com/hop${calls}`);
    });

    const res = await makeApp(fetchImpl).request("/resolve?source=bing&idx=0");
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("upstream:too-many-redirects");
    // Bounded: 1 initial + MAX_REDIRECTS hops, not unbounded.
    expect(calls).toBeLessThanOrEqual(4);
  });

  it("a 3xx without Location is an upstream error, not a crash", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 302 }));
    const res = await makeApp(fetchImpl).request("/resolve?source=bing&idx=0");
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("upstream:302-no-location");
  });

  it("distinguishes a timeout from a generic fetch failure", async () => {
    const fetchImpl = vi.fn(async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    });
    const res = await makeApp(fetchImpl).request("/resolve?source=bing&idx=0");
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("upstream:timeout");
  });

  it("sends a browser-like User-Agent (Bing 403s the default Workers UA)", async () => {
    let headers: Headers | undefined;
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      headers = new Headers(init?.headers);
      return bingJson();
    });

    await makeApp(fetchImpl).request("/resolve?source=bing&idx=0");
    expect(headers?.get("user-agent")).toMatch(/Mozilla\/5\.0/);
  });

  it("api source also follows redirects and re-guards them", async () => {
    const seen: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      seen.push(url);
      if (seen.length === 1) return redirectTo("https://cdn.example.com/final.jpg");
      return new Response(null, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    });

    const res = await makeApp(fetchImpl).request(
      `/resolve?source=api&url=${q("https://api.example.com/wp")}`,
    );
    expect(res.status).toBe(200);
    // The resolved image URL is the FINAL hop, not the original endpoint.
    expect(await res.json()).toEqual({ imageUrl: "https://cdn.example.com/final.jpg" });
  });
});
