import { describe, expect, it, vi } from "vitest";
import type { WallpaperConfig } from "@beacon/shared";

import {
  DEFAULT_REFRESH_HOURS,
  WALLPAPER_CACHE_STORAGE_KEY,
  resolveWallpaperImageUrl,
  wallpaperCacheKey,
  wallpaperResolveQuery,
} from "./resolve";

const HOUR = 60 * 60 * 1000;

/** Minimal in-memory Storage stand-in for node tests. */
function fakeStorage(initial?: string) {
  const map = new Map<string, string>();
  if (initial !== undefined) map.set(WALLPAPER_CACHE_STORAGE_KEY, initial);
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    dump: () => map.get(WALLPAPER_CACHE_STORAGE_KEY) ?? null,
  };
}

const bing: WallpaperConfig = { mode: "bing-daily" };
const api: WallpaperConfig = {
  mode: "api-url",
  apiUrl: "https://api.example.com/wp?fmt=json",
};

describe("wallpaperResolveQuery / wallpaperCacheKey", () => {
  it("bing-daily maps to source=bing with idx", () => {
    expect(wallpaperResolveQuery(bing)).toBe("/api/wallpaper/resolve?source=bing&idx=0");
    expect(wallpaperResolveQuery({ mode: "bing-daily", bingIndex: 3 })).toBe(
      "/api/wallpaper/resolve?source=bing&idx=3",
    );
    expect(wallpaperCacheKey(bing)).toBe("bing:0");
    expect(wallpaperCacheKey({ mode: "bing-daily", bingIndex: 3 })).toBe("bing:3");
  });

  it("api-url maps to source=api with encoded url", () => {
    expect(wallpaperResolveQuery(api)).toBe(
      `/api/wallpaper/resolve?source=api&url=${encodeURIComponent(api.apiUrl!)}`,
    );
    expect(wallpaperCacheKey(api)).toBe(`api:${api.apiUrl}`);
  });

  it("local modes and api-url without apiUrl resolve to null", () => {
    expect(wallpaperResolveQuery({ mode: "none" })).toBeNull();
    expect(wallpaperResolveQuery({ mode: "solid", color: "#fff" })).toBeNull();
    expect(wallpaperResolveQuery({ mode: "api-url" })).toBeNull();
    expect(wallpaperCacheKey({ mode: "image-url", imageUrl: "https://x/a.jpg" })).toBeNull();
  });
});

describe("resolveWallpaperImageUrl", () => {
  it("fetches, validates https, and writes the cache", async () => {
    const storage = fakeStorage();
    const fetchJson = vi.fn(async () => ({ imageUrl: "https://cdn.example.com/a.jpg" }));
    const now = () => 1_000_000;

    const url = await resolveWallpaperImageUrl(bing, { fetchJson, storage, now });
    expect(url).toBe("https://cdn.example.com/a.jpg");
    expect(fetchJson).toHaveBeenCalledWith("/api/wallpaper/resolve?source=bing&idx=0");
    expect(JSON.parse(storage.dump()!)).toEqual({
      key: "bing:0",
      imageUrl: "https://cdn.example.com/a.jpg",
      at: 1_000_000,
    });
  });

  it("serves from cache within TTL without fetching", async () => {
    const at = 1_000_000;
    const storage = fakeStorage(
      JSON.stringify({ key: "bing:0", imageUrl: "https://cdn.example.com/c.jpg", at }),
    );
    const fetchJson = vi.fn();

    const url = await resolveWallpaperImageUrl(bing, {
      fetchJson,
      storage,
      now: () => at + (DEFAULT_REFRESH_HOURS - 1) * HOUR,
    });
    expect(url).toBe("https://cdn.example.com/c.jpg");
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it("refetches when the cache is expired or keyed to another source", async () => {
    const at = 1_000_000;
    const fresh = { imageUrl: "https://cdn.example.com/new.jpg" };

    // Expired (default TTL 24h)
    const expired = fakeStorage(
      JSON.stringify({ key: "bing:0", imageUrl: "https://cdn.example.com/old.jpg", at }),
    );
    const f1 = vi.fn(async () => fresh);
    expect(
      await resolveWallpaperImageUrl(bing, {
        fetchJson: f1,
        storage: expired,
        now: () => at + 25 * HOUR,
      }),
    ).toBe(fresh.imageUrl);
    expect(f1).toHaveBeenCalledTimes(1);

    // Key mismatch (cache belongs to api source)
    const mismatched = fakeStorage(
      JSON.stringify({ key: "api:https://other", imageUrl: "https://cdn.example.com/old.jpg", at }),
    );
    const f2 = vi.fn(async () => fresh);
    expect(
      await resolveWallpaperImageUrl(bing, {
        fetchJson: f2,
        storage: mismatched,
        now: () => at + 1,
      }),
    ).toBe(fresh.imageUrl);
    expect(f2).toHaveBeenCalledTimes(1);
  });

  it("honors refreshEveryHours for the TTL window", async () => {
    const at = 1_000_000;
    const cfg: WallpaperConfig = { ...api, refreshEveryHours: 2 };
    const storage = fakeStorage(
      JSON.stringify({ key: `api:${api.apiUrl}`, imageUrl: "https://cdn.example.com/c.jpg", at }),
    );

    const hit = vi.fn();
    expect(
      await resolveWallpaperImageUrl(cfg, { fetchJson: hit, storage, now: () => at + 1 * HOUR }),
    ).toBe("https://cdn.example.com/c.jpg");
    expect(hit).not.toHaveBeenCalled();

    const miss = vi.fn(async () => ({ imageUrl: "https://cdn.example.com/new.jpg" }));
    expect(
      await resolveWallpaperImageUrl(cfg, { fetchJson: miss, storage, now: () => at + 3 * HOUR }),
    ).toBe("https://cdn.example.com/new.jpg");
    expect(miss).toHaveBeenCalledTimes(1);
  });

  it("returns null on fetch failure, non-https payload, or malformed cache", async () => {
    const throwing = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(
      await resolveWallpaperImageUrl(bing, { fetchJson: throwing, storage: null }),
    ).toBeNull();

    const insecure = vi.fn(async () => ({ imageUrl: "http://cdn.example.com/a.jpg" }));
    expect(
      await resolveWallpaperImageUrl(bing, { fetchJson: insecure, storage: null }),
    ).toBeNull();

    const junkCache = fakeStorage("{not json");
    const afterJunk = vi.fn(async () => ({ imageUrl: "https://cdn.example.com/ok.jpg" }));
    expect(
      await resolveWallpaperImageUrl(bing, {
        fetchJson: afterJunk,
        storage: junkCache,
        now: () => 5,
      }),
    ).toBe("https://cdn.example.com/ok.jpg");
  });

  it("returns null for non-remote modes without fetching", async () => {
    const fetchJson = vi.fn();
    expect(
      await resolveWallpaperImageUrl({ mode: "none" }, { fetchJson, storage: null }),
    ).toBeNull();
    expect(fetchJson).not.toHaveBeenCalled();
  });
});
