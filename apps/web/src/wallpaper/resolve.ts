/**
 * Client-side resolution of remote wallpaper modes (design §C / KD-34).
 *
 * `bing-daily` and `api-url` cannot feed `applyWallpaper` directly — they name
 * a *source*, not an image. This module asks the server's SSRF-guarded
 * `/api/wallpaper/resolve` endpoint for the concrete https image URL, caches it
 * in localStorage under a TTL (`refreshEveryHours`, default 24h), and returns
 * null on any failure so callers keep the ambient backdrop (graceful offline).
 *
 * Deps (fetcher / storage / clock) are injectable for node-env tests.
 */

import { isHttpsAbsoluteUrl, type WallpaperConfig } from "@beacon/shared";

import { apiClient } from "../api/client";

export const WALLPAPER_CACHE_STORAGE_KEY = "beacon.wallpaper.resolved.v1";

/** Default cache TTL when the config does not set refreshEveryHours. */
export const DEFAULT_REFRESH_HOURS = 24;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface ResolveDeps {
  /** GET a JSON body from an API path. Defaults to apiClient.get. */
  fetchJson?: (path: string) => Promise<unknown>;
  /** Cache backend; null disables caching. Defaults to window.localStorage. */
  storage?: StorageLike | null;
  /** A browser caller can require a successful image load before caching. */
  preload?: (url: string) => Promise<boolean>;
  signal?: AbortSignal;
  /** Clock (ms). Defaults to Date.now. */
  now?: () => number;
}

/** Resolve-endpoint query for a remote-mode config; null for local modes. */
export function wallpaperResolveQuery(config: WallpaperConfig): string | null {
  if (config.mode === "bing-daily") {
    return `/api/wallpaper/resolve?source=bing&idx=${config.bingIndex ?? 0}`;
  }
  if (config.mode === "api-url" && config.apiUrl) {
    return `/api/wallpaper/resolve?source=api&url=${encodeURIComponent(config.apiUrl)}`;
  }
  return null;
}

/** Identity of a remote source — cache entries from other sources are stale. */
export function wallpaperCacheKey(config: WallpaperConfig): string | null {
  if (config.mode === "bing-daily") return `bing:${config.bingIndex ?? 0}`;
  if (config.mode === "api-url" && config.apiUrl) return `api:${config.apiUrl}`;
  return null;
}

interface CacheEntry {
  key: string;
  imageUrl: string;
  at: number;
}

function readCache(storage: StorageLike, key: string, ttlMs: number, now: number): string | null {
  try {
    const raw = storage.getItem(WALLPAPER_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw) as Partial<CacheEntry>;
    if (
      entry.key === key &&
      typeof entry.imageUrl === "string" &&
      isHttpsAbsoluteUrl(entry.imageUrl) &&
      typeof entry.at === "number" &&
      now - entry.at < ttlMs
    ) {
      return entry.imageUrl;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCache(storage: StorageLike, entry: CacheEntry): void {
  try {
    storage.setItem(WALLPAPER_CACHE_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Quota/serialization failures must never break wallpaper apply.
  }
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Resolve a remote-mode config to an https image URL, or null on failure /
 * non-remote mode. Never throws.
 */
export async function resolveWallpaperImageUrl(
  config: WallpaperConfig,
  deps: ResolveDeps = {},
): Promise<string | null> {
  const query = wallpaperResolveQuery(config);
  const cacheKey = wallpaperCacheKey(config);
  if (!query || !cacheKey) return null;

  const now = deps.now ?? Date.now;
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
  const ttlMs =
    (config.refreshEveryHours ?? DEFAULT_REFRESH_HOURS) * 60 * 60 * 1000;

  const cached = storage && readCache(storage, cacheKey, ttlMs, now());
  try {
    let imageUrl = cached;
    if (!imageUrl) {
      const fetchJson = deps.fetchJson ??
        ((path: string) => apiClient.get<unknown>(path, { signal: deps.signal }));
      const body = (await fetchJson(query)) as { imageUrl?: unknown };
      if (typeof body?.imageUrl !== "string" || !isHttpsAbsoluteUrl(body.imageUrl)) {
        return null;
      }
      imageUrl = body.imageUrl;
    }

    if (deps.signal?.aborted) return null;
    const loaded = !deps.preload || await deps.preload(imageUrl);
    if (deps.signal?.aborted) return null;
    if (!loaded) {
      // Don't evict another tab's replacement while our load was pending.
      if (storage && cached && readCache(storage, cacheKey, ttlMs, now()) === cached) {
        storage.removeItem(WALLPAPER_CACHE_STORAGE_KEY);
      }
      return null;
    }
    if (storage && !cached) {
      writeCache(storage, { key: cacheKey, imageUrl, at: now() });
    }
    return imageUrl;
  } catch {
    return null;
  }
}
