/** @vitest-environment happy-dom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { WeatherKind } from "@beacon/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WeatherEffects } from "./WeatherEffects";

function drawingContext() {
  return {
    setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(),
    beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
    moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
  };
}

describe("WeatherEffects", () => {
  let host: HTMLElement;
  let root: Root;
  let drawing: ReturnType<typeof drawingContext>;
  let frames: Map<number, FrameRequestCallback>;
  let resize: () => void;
  let disconnect: ReturnType<typeof vi.fn>;
  let media: MediaQueryList;
  let hidden = false;
  let reduced = false;
  let width = 1000;
  let height = 750;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    hidden = reduced = false;
    width = 1000;
    height = 750;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    drawing = drawingContext();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      drawing as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockImplementation(() => width);
    vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockImplementation(() => height);
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    media = window.matchMedia("(prefers-reduced-motion: reduce)");
    vi.spyOn(media, "matches", "get").mockImplementation(() => reduced);
    vi.spyOn(window, "matchMedia").mockReturnValue(media);

    disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      constructor(onResize: () => void) { resize = onResize; }
      observe() {}
      disconnect = disconnect;
    });
    let next = 0;
    frames = new Map();
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.set(++next, callback);
      return next;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function show(kind: WeatherKind, intensity = 1, isDay = false) {
    await act(async () => {
      root.render(<WeatherEffects kind={kind} isDay={isDay} intensity={intensity} />);
    });
  }

  function tick(now: number) {
    expect(frames.size).toBe(1);
    const [[id, callback]] = [...frames] as [[number, FrameRequestCallback]];
    frames.delete(id);
    callback(now);
  }

  it("uses CSS-only cloud and fog layers, with no pointer or animation loop", async () => {
    for (const kind of ["cloudy", "fog"] as const) {
      await show(kind, 2, true);
      const layer = host.querySelector<HTMLElement>(".hp-weather-effects")!;
      expect(layer.dataset.kind).toBe(kind);
      expect(layer.dataset.day).toBe("true");
      expect(layer.getAttribute("aria-hidden")).toBe("true");
      expect(layer.style.opacity).toBe("1");
      expect(host.querySelector("canvas")).toBeNull();
      expect(frames.size).toBe(0);
    }
  });

  it.each(["clear", "rain", "storm", "snow"] as const)(
    "draws %s at a capped frame rate and cancels the loop at zero intensity",
    async (kind) => {
      await show(kind);
      tick(100);
      const paint = kind === "rain" || kind === "storm" ? drawing.stroke : drawing.arc;
      expect(paint).toHaveBeenCalled();
      tick(108);
      expect(drawing.clearRect).toHaveBeenCalledTimes(1);
      tick(160);
      expect(drawing.clearRect).toHaveBeenCalledTimes(2);
      await show(kind, 0);
      expect(host.firstElementChild).toBeNull();
      expect(frames.size).toBe(0);
      expect(disconnect).toHaveBeenCalledOnce();
    },
  );

  it("bounds the backing store and particle count on large, high-DPI displays", async () => {
    await show("rain");
    width = 7680;
    height = 4320;
    resize();
    const canvas = host.querySelector("canvas")!;
    expect(canvas.width * canvas.height).toBeLessThan(2_105_000);
    tick(100);
    expect(drawing.stroke.mock.calls.length).toBeLessThanOrEqual(310);
    drawing.stroke.mockClear();
    await show("rain", 0.25);
    tick(150);
    expect(drawing.stroke.mock.calls.length).toBeLessThanOrEqual(155);
    expect(drawing.stroke).toHaveBeenCalled();
  });

  it("pauses while the tab is hidden, resumes once, then cleans up on unmount", async () => {
    await show("snow");
    tick(100);
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(frames.size).toBe(0);
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    tick(55000);
    await act(async () => root.render(null));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(frames.size).toBe(0);
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("reacts to reduced-motion changes without leaving any running canvas", async () => {
    reduced = true;
    await show("storm");
    expect(host.querySelector("canvas")).toBeNull();
    expect(frames.size).toBe(0);
    reduced = false;
    await act(async () => { media.dispatchEvent(new Event("change")); });
    tick(100);
    reduced = true;
    await act(async () => { media.dispatchEvent(new Event("change")); });
    expect(host.querySelector("canvas")).toBeNull();
    expect(frames.size).toBe(0);
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
