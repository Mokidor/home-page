/** @vitest-environment happy-dom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as luminance from "../wallpaper/luminance";
import { apiClient } from "../api/client";
import { WALLPAPER_CACHE_STORAGE_KEY } from "../wallpaper/resolve";
import { useWallpaperFromBootstrap } from "./useWallpaperFromBootstrap";

const wallpaper = { mode: "bing-daily", refreshEveryHours: 2 };
vi.mock("../api/queries", () => ({
  useBootstrapQuery: () => ({ data: { settings: { wallpaper } } }),
}));

const broken = "https://cdn.example.org/missing.jpg";
const valid = "https://cdn.example.org/current.jpg";
const retryMs = 5 * 60_000;
const periodMs = 2 * 3_600_000;
const images: TestImage[] = [];

class TestImage {
  src = "";
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { images.push(this); }
}

function Page() {
  const { move } = useWallpaperFromBootstrap();
  return (
    <div className="hp-backdrop">
      <div className="hp-backdrop__fill" />
      <button onClick={() => move(1)}>Next</button>
    </div>
  );
}

describe("remote wallpaper refresh", () => {
  let host: HTMLDivElement;
  let root: Root;
  const cache = () => localStorage.getItem(WALLPAPER_CACHE_STORAGE_KEY);
  const mode = () => host.querySelector<HTMLElement>(".hp-backdrop")?.dataset.wallpaperMode;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("Image", TestImage);
    images.length = 0;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    document.documentElement.removeAttribute("data-hp-wallpaper-polarity");
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("keeps the local scene until an image loads and retries broken URLs in five minutes", async () => {
    const get = vi.spyOn(apiClient, "get")
      .mockResolvedValueOnce({ imageUrl: broken })
      .mockResolvedValue({ imageUrl: valid });
    await act(async () => root.render(<Page />));
    expect(images[0]?.src).toBe(broken);
    expect(cache()).toBeNull();
    await act(async () => images[0]!.onerror?.());
    expect(mode()).toBe("beacon");
    await vi.advanceTimersByTimeAsync(retryMs - 1);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(images[1]?.src).toBe(valid);
    expect(mode()).toBe("beacon");
    await act(async () => images[1]!.onload?.());
    expect(mode()).toBe("image-url");
    expect(JSON.parse(cache()!).imageUrl).toBe(valid);
    await vi.advanceTimersByTimeAsync(periodMs - 1);
    expect(get).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("evicts a failed cached URL before retrying the resolver", async () => {
    localStorage.setItem(WALLPAPER_CACHE_STORAGE_KEY, JSON.stringify({
      key: "bing:0", imageUrl: broken, at: Date.now(),
    }));
    const get = vi.spyOn(apiClient, "get").mockResolvedValue({ imageUrl: valid });
    await act(async () => root.render(<Page />));
    expect(get).not.toHaveBeenCalled();
    expect(images[0]?.src).toBe(broken);
    await act(async () => images[0]!.onerror?.());
    expect(cache()).toBeNull();
    await vi.advanceTimersByTimeAsync(retryMs);
    expect(get).toHaveBeenCalledOnce();
    expect(images[1]?.src).toBe(valid);
  });

  it("does not apply stale luminance after the next image has loaded", async () => {
    let finishFirst!: (value: number) => void;
    const first = new Promise<number>(resolve => { finishFirst = resolve; });
    const meter = vi.spyOn(luminance, "measureImageLuminance")
      .mockReturnValueOnce(first).mockResolvedValueOnce(0);
    vi.spyOn(apiClient, "get")
      .mockResolvedValueOnce({ imageUrl: valid })
      .mockResolvedValueOnce({ imageUrl: "https://cdn.example.org/later.jpg" });
    await act(async () => root.render(<Page />));
    await act(async () => images[0]!.onload?.());
    await vi.advanceTimersByTimeAsync(periodMs);
    await act(async () => images[1]!.onload?.());
    expect(meter).toHaveBeenCalledTimes(2);
    await act(async () => finishFirst(1));
    expect(document.documentElement.getAttribute("data-hp-wallpaper-polarity")).toBe("light-on-dark");
  });

  it("times out a stalled image and preserves another tab's newer cache entry", async () => {
    const entry = (imageUrl: string) => JSON.stringify({ key: "bing:0", imageUrl, at: Date.now() });
    localStorage.setItem(WALLPAPER_CACHE_STORAGE_KEY, entry(broken));
    const get = vi.spyOn(apiClient, "get").mockResolvedValue({ imageUrl: broken });
    await act(async () => root.render(<Page />));
    const replacement = entry(valid);
    localStorage.setItem(WALLPAPER_CACHE_STORAGE_KEY, replacement);
    await vi.advanceTimersByTimeAsync(30_000 + retryMs);
    expect(cache()).toBe(replacement);
    expect(get).not.toHaveBeenCalled();
    expect(images[1]?.src).toBe(valid);
    await act(async () => images[1]!.onload?.());
    expect(mode()).toBe("image-url");
  });

  it("ignores late images after switching back to a local scene", async () => {
    const get = vi.spyOn(apiClient, "get").mockResolvedValue({ imageUrl: valid });
    await act(async () => root.render(<Page />));
    await act(async () => host.querySelector("button")!.click());
    await act(async () => images[0]!.onload?.());
    expect(mode()).toBe("beacon");
    expect(cache()).toBeNull();
    await vi.advanceTimersByTimeAsync(periodMs);
    expect(get).toHaveBeenCalledOnce();
  });
});
