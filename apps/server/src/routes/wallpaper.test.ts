import { describe, expect, it, vi } from "vitest";

import type { AppDeps } from "../app";
import {
  buildBingImageUrl,
  clampBingIdx,
  extractImageUrl,
  sanitizeMkt,
  wallpaperRoutes,
} from "./wallpaper";

const deps = {} as AppDeps;

function jsonResponse(body: unknown, contentType = "application/json"): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": contentType },
  });
}

function makeApp(fetchImpl: unknown) {
  return wallpaperRoutes(deps, fetchImpl as typeof fetch);
}

const q = (u: string) => encodeURIComponent(u);

describe("wallpaper resolve helpers", () => {
  it("sanitizeMkt / clampBingIdx", () => {
    expect(sanitizeMkt("zh-CN")).toBe("zh-CN");
    expect(sanitizeMkt("bad")).toBe("en-US");
    expect(sanitizeMkt(undefined)).toBe("en-US");
    expect(clampBingIdx("3")).toBe(3);
    expect(clampBingIdx("9")).toBe(0);
    expect(clampBingIdx("-1")).toBe(0);
    expect(clampBingIdx(undefined)).toBe(0);
  });

  it("buildBingImageUrl requires a path urlbase", () => {
    expect(buildBingImageUrl("/th?id=OHR.X")).toBe(
      "https://www.bing.com/th?id=OHR.X_UHD.jpg",
    );
    expect(buildBingImageUrl("http://evil/x")).toBeNull();
    expect(buildBingImageUrl(42)).toBeNull();
  });

  it("extractImageUrl picks https fields only", () => {
    expect(extractImageUrl({ imageUrl: "https://cdn/x.jpg" })).toBe("https://cdn/x.jpg");
    expect(extractImageUrl({ url: "https://cdn/y.png" })).toBe("https://cdn/y.png");
    expect(extractImageUrl({ url: "http://cdn/z.png" })).toBeNull();
    expect(extractImageUrl({ nope: "https://cdn/x" })).toBeNull();
    expect(extractImageUrl(null)).toBeNull();
  });
});

describe("GET /api/wallpaper/resolve", () => {
  it("400 on missing/invalid source (no fetch)", async () => {
    const fetchImpl = vi.fn();
    const res = await makeApp(fetchImpl).request("/resolve");
    expect(res.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("bing happy path builds the UHD url", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL) =>
      jsonResponse({ images: [{ urlbase: "/th?id=OHR.Test" }] }),
    );
    const res = await makeApp(fetchImpl).request("/resolve?source=bing&idx=0&mkt=en-US");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      imageUrl: "https://www.bing.com/th?id=OHR.Test_UHD.jpg",
    });
    expect(String(fetchImpl.mock.calls[0]![0])).toContain(
      "https://www.bing.com/HPImageArchive.aspx",
    );
  });

  it("api: blocks a private URL before fetching", async () => {
    const fetchImpl = vi.fn();
    const res = await makeApp(fetchImpl).request(
      `/resolve?source=api&url=${q("https://169.254.169.254/latest")}`,
    );
    expect(res.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("api: json payload resolves to the extracted imageUrl", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ imageUrl: "https://cdn.example.com/p.jpg" }),
    );
    const res = await makeApp(fetchImpl).request(
      `/resolve?source=api&url=${q("https://api.example.com/wp")}`,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ imageUrl: "https://cdn.example.com/p.jpg" });
  });

  it("api: image content-type returns the guarded url itself", async () => {
    const url = "https://img.example.com/today.jpg";
    const fetchImpl = vi.fn(
      async () =>
        new Response("", { status: 200, headers: { "content-type": "image/jpeg" } }),
    );
    const res = await makeApp(fetchImpl).request(`/resolve?source=api&url=${q(url)}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ imageUrl: url });
  });

  it("api: upstream throw → 502", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("boom");
    });
    const res = await makeApp(fetchImpl).request(
      `/resolve?source=api&url=${q("https://api.example.com/wp")}`,
    );
    expect(res.status).toBe(502);
  });

  it("api: unsupported content-type → 415", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response("<html/>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    );
    const res = await makeApp(fetchImpl).request(
      `/resolve?source=api&url=${q("https://api.example.com/wp")}`,
    );
    expect(res.status).toBe(415);
  });
});
