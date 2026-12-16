/** @vitest-environment happy-dom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiClient } from "../../api/client";
import WeatherPanel from "./WeatherPanel";
import type { WeatherPreferences } from "./WeatherWidget";

const prefs: WeatherPreferences = {
  place: { name: "Test", area: "", lat: 0, lon: 0 },
  provider: "open-meteo",
  effect: "off",
};

describe("weather location picker", () => {
  let host: HTMLDivElement;
  let root: Root;
  const onChange = vi.fn();

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    onChange.mockClear();
    await act(async () => root.render(
      <WeatherPanel preferences={prefs} providers={["open-meteo"]} pending={false}
        isError={false} onChange={onChange} onRetry={vi.fn()} onClose={vi.fn()} />,
    ));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function search(term: string) {
    const input = host.querySelector("input")!;
    await act(async () => {
      // Use the native setter so the input event also reaches React's tracker.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, term);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    return host.querySelector<HTMLButtonElement>(".weather-results button")!;
  }

  it("submits a district/town/road query, and changes place only after selection", async () => {
    const term = "示例市测试区示范镇星光路12号";
    const place = { name: "星光路", area: "测试区 示范镇", lat: 12.3456, lon: 34.5678 };
    const get = vi.spyOn(apiClient, "get").mockResolvedValue({ places: [place] });
    const result = await search("  " + term + "   ");
    expect(get).toHaveBeenCalledWith("/api/weather/places?q=" + encodeURIComponent(term),
      expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(result.textContent).toContain(place.area);
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => result.click());
    expect(onChange).toHaveBeenCalledWith({ ...prefs, place });
    expect(host.querySelector("input")!.value).toBe("");
    expect(host.querySelector(".weather-results")).toBeNull();
  });

  it("retains rounded coordinates when reverse geocoding fails", async () => {
    const get = vi.spyOn(apiClient, "get").mockRejectedValue(new Error("offline"));
    const result = await search("12.345678，-34.123456");
    expect(get).toHaveBeenCalledWith("/api/weather/places?lat=12.3457&lon=-34.1235", expect.anything());
    await act(async () => result.click());
    expect(onChange).toHaveBeenCalledWith({
      ...prefs, place: { name: "12.3457, -34.1235", area: "", lat: 12.3457, lon: -34.1235 },
    });
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});
