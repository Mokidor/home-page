import { ErrorCode } from "@beacon/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppDeps } from "../app";
import { weatherRoutes } from "./weather";

const point = "lat=22.28183&lon=114.16273";
const keys = { caiyunToken: "test-token", openWeatherKey: "test-key" };
const epoch = Date.UTC(2026, 0, 1) / 1000;
const unavailability = { error: "Weather service unavailable", code: ErrorCode.INTERNAL_ERROR };
let now = epoch * 1000;

// Worker requests share a short-lived cache. Advance the injected clock between
// scenarios so no previous scenario can supply a result instead of the mock.
beforeEach(() => { now += 86_400_000; });

function routes(fetchImpl: typeof fetch, config: Partial<AppDeps> = {}) {
  return weatherRoutes({ now: () => now, ...config } as AppDeps, fetchImpl);
}

function fixture(body: unknown, config: Partial<AppDeps> = {}) {
  const upstream = vi.fn(async (_url: RequestInfo | URL) => Response.json(body));
  const app = routes(upstream, config);
  const requested = () => new URL(String(upstream.mock.calls[0]?.[0]));
  return { app, upstream, requested };
}

const meteo = (code: number) => ({
  current: {
    time: epoch, weather_code: code, temperature_2m: 19.7, apparent_temperature: 18.8,
    is_day: 1, relative_humidity_2m: 89, wind_speed_10m: 17,
  },
});

const caiyun = (skycon: string, tzshift = 8 * 3600) => ({
  status: "ok", server_time: epoch, tzshift,
  result: { realtime: {
    temperature: -2.1, apparent_temperature: -6.3, humidity: 0.719,
    skycon, wind: { speed: 14.6 },
  } },
});

const openweather = (id: number, icon = "10n") => ({
  dt: epoch, weather: [{ id, icon }], wind: { speed: 5 },
  main: { temp: 23.4, feels_like: 24.6, humidity: 76 },
});

describe("GET /api/weather/current", () => {
  it("defaults to Open-Meteo and requests Unix timestamps and metric observations", async () => {
    const { app, requested } = fixture(meteo(45));
    const response = await app.request(`/current?${point}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      providers: ["open-meteo"],
      weather: {
        provider: "open-meteo", kind: "fog", observedAt: epoch * 1000, isDay: true,
        temperature: 19.7, feelsLike: 18.8, humidity: 89, windKmh: 17,
      },
    });
    expect(requested().hostname).toBe("api.open-meteo.com");
    expect(requested().searchParams.get("latitude")).toBe("22.28183");
    expect(requested().searchParams.get("longitude")).toBe("114.16273");
    expect(requested().searchParams.get("current")?.split(",")).toContain("wind_speed_10m");
    expect(requested().searchParams.get("timeformat")).toBe("unixtime");
  });

  it("converts Caiyun fractional humidity and puts longitude before latitude", async () => {
    const { app, requested } = fixture(caiyun("PARTLY_CLOUDY_NIGHT"), keys);
    const response = await app.request(`/current?${point}&provider=caiyun`);
    expect(await response.json()).toEqual({
      providers: ["open-meteo", "caiyun", "openweather"],
      weather: {
        provider: "caiyun", kind: "cloudy", observedAt: epoch * 1000, isDay: false,
        temperature: -2.1, feelsLike: -6.3, humidity: 72, windKmh: 14.6,
      },
    });
    expect(requested().hostname).toBe("api.caiyunapp.com");
    expect(requested().pathname).toContain("/114.16273,22.28183/realtime");
    expect(requested().searchParams.get("unit")).toBe("metric");
  });

  it("converts OpenWeather metric wind from m/s to km/h and honors the night icon", async () => {
    const { app, requested } = fixture(openweather(501), { openWeatherKey: keys.openWeatherKey });
    const response = await app.request(`/current?${point}&provider=openweather`);
    expect(await response.json()).toEqual({
      providers: ["open-meteo", "openweather"],
      weather: {
        provider: "openweather", kind: "rain", isDay: false, observedAt: epoch * 1000,
        temperature: 23.4, feelsLike: 24.6, humidity: 76, windKmh: 18,
      },
    });
    expect(requested().hostname).toBe("api.openweathermap.org");
    expect(requested().searchParams.get("appid")).toBe(keys.openWeatherKey);
    expect(requested().searchParams.get("units")).toBe("metric");
  });

  it.each([
    [0, "clear"], [1, "clear"], [2, "cloudy"], [48, "fog"],
    [51, "rain"], [80, "rain"], [71, "snow"], [85, "snow"], [86, "snow"], [95, "storm"],
  ] as const)("maps Open-Meteo code %i to %s", async (code, kind) => {
    const { app } = fixture(meteo(code));
    const response = await app.request(`/current?${point}`);
    expect(await response.json()).toMatchObject({ weather: { kind } });
  });

  it.each([
    ["CLEAR_DAY", 0, "clear", true], ["CLEAR_NIGHT", 8, "clear", false],
    ["CLOUDY", 6, "cloudy", true], ["LIGHT_RAIN", 18, "rain", false],
    ["STORM_SNOW", -7, "snow", true], ["THUNDER_SHOWER", 8, "storm", true],
    ["MODERATE_HAZE", 8, "fog", true], ["SAND_STORM", 8, "fog", true],
  ] as const)("maps Caiyun %s with a UTC offset of %i hours", async (sky, offset, kind, isDay) => {
    const { app } = fixture(caiyun(sky, offset * 3600), keys);
    const response = await app.request(`/current?${point}&provider=caiyun`);
    expect(await response.json()).toMatchObject({ weather: { kind, isDay } });
  });

  it.each([
    [201, "storm"], [301, "rain"], [520, "rain"], [611, "snow"],
    [701, "fog"], [800, "clear"], [803, "cloudy"],
  ] as const)("maps OpenWeather code %i to %s", async (code, kind) => {
    const { app } = fixture(openweather(code, "01d"), keys);
    const response = await app.request(`/current?${point}&provider=openweather`);
    expect(await response.json()).toMatchObject({ weather: { kind, isDay: true } });
  });

  it("caches each provider and point separately for ten minutes", async () => {
    const upstream = vi.fn(async (uri: RequestInfo | URL) =>
      Response.json(String(uri).includes("openweathermap") ? openweather(800) : meteo(95)),
    );
    const app = routes(upstream, keys);
    const path = `/current?${point}`;
    await app.request(path);
    now += 599_999;
    await app.request(path + "&provider=open-meteo");
    expect(upstream).toHaveBeenCalledOnce();
    await app.request(path + "&provider=openweather");
    await app.request("/current?lat=22.28184&lon=114.16273");
    expect(upstream).toHaveBeenCalledTimes(3);
    now++;
    await app.request(path);
    expect(upstream).toHaveBeenCalledTimes(4);
  });
});

describe("GET /api/weather/places", () => {
  it.each([
    ["广东省东莞市长安镇东门中路", "广东省 东莞市 长安镇 东门中路"],
    ["北京市朝阳区三里屯街道工人体育场北路", "北京市 朝阳区 三里屯街道 工人体育场北路"],
    ["山东省青岛市市北区镇江路12号", "山东省 青岛市 市北区 镇江路 12号"],
    ["新北市板橋區文化路", "新北市 板橋區 文化路"],
    ["Baker Street, London", "Baker Street, London"],
  ])("segments a forward lookup for %s", async (address, query) => {
    const { app, requested } = fixture({ features: [] });
    const response = await app.request(`/places?q=${encodeURIComponent(address)}`);
    expect(await response.json()).toEqual({ places: [] });
    expect(requested().pathname).toBe("/api/");
    expect(requested().searchParams.get("q")).toBe(query);
    expect(requested().searchParams.get("limit")).toBe("6");
  });

  it("reads GeoJSON longitude first and filters invalid or unnamed results", async () => {
    const geometry = { coordinates: [113.8, 22.8] };
    const { app } = fixture({ features: [
      { properties: { name: "长安镇", state: "广东省", city: "东莞市", district: "长安镇", county: "东莞市" }, geometry },
      { properties: { street: "东门中路", city: "东莞市" }, geometry },
      { properties: { name: "Bad" }, geometry: { coordinates: [3, 234] } },
      { properties: {}, geometry }, null,
    ] });
    const response = await app.request("/places?q=ChangAn");
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=86400");
    expect(await response.json()).toEqual({ places: [
      { name: "长安镇", area: "广东省 · 东莞市", lat: 22.8, lon: 113.8 },
      { name: "东门中路", area: "东莞市", lat: 22.8, lon: 113.8 },
    ] });
  });

  it("uses a nearby street as a label while retaining the exact GPS point", async () => {
    const { app, requested } = fixture({ features: [{
      properties: { street: "皇后大道中", name: "中环大厦", city: "香港" },
      geometry: { coordinates: [114.18, 22.3] },
    }] });
    const response = await app.request(`/places?${point}`);
    expect(requested().pathname).toBe("/reverse");
    expect(requested().searchParams.get("limit")).toBe("1");
    expect(requested().searchParams.get("lat")).toBe("22.28183");
    expect(requested().searchParams.get("lon")).toBe("114.16273");
    expect(await response.json()).toEqual({ places: [
      { name: "皇后大道中", area: "香港", lat: 22.28183, lon: 114.16273 },
    ] });
  });
});

describe("weather validation and failures", () => {
  it.each([
    "/current", "/current?lat=91&lon=1", "/current?lat=-1&lon=-181",
    "/current?lat=abc&lon=3", "/current?lat=%20&lon=0", "/current?lat=10",
    `/current?${point}&provider=unknown`, `/current?${point}&provider=caiyun`,
    `/current?${point}&provider=openweather`, "/places", "/places?q=A",
    "/places?q=%20%20", `/places?q=${"a".repeat(101)}`, "/places?lon=3&lat=91",
  ])("rejects %s without upstream requests", async (path) => {
    const { app, upstream } = fixture({});
    const response = await app.request(path);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("sanitizes HTTP, parse and transport failures and only caches a successful retry", async () => {
    const upstream = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Provider unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response("not json"))
      .mockResolvedValueOnce(Response.json({ current: { temperature_2m: null } }))
      .mockRejectedValueOnce(new Error("Private provider message"))
      .mockResolvedValueOnce(Response.json(meteo(0)));
    const app = routes(upstream);
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await app.request(`/current?${point}`);
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual(unavailability);
    }
    expect((await app.request(`/current?${point}`)).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(5);
  });

  it("returns a generic 502 on malformed geocoding data", async () => {
    const response = await fixture({ features: null }).app.request("/places?q=London");
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual(unavailability);
  });

  it("times out an unresponsive upstream and releases its timer", async () => {
    vi.useFakeTimers();
    try {
      const app = routes(async (_uri, init) => new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }));
      const pending = app.request(`/current?${point}`);
      await vi.advanceTimersByTimeAsync(6500);
      const response = await pending;
      expect(response.status).toBe(502);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports QWeather with X-QW-Api-Key header and maps QWeather icon codes", async () => {
    const qweatherBody = {
      code: "200",
      now: {
        obsTime: "2026-01-01T08:00+08:00",
        temp: "18",
        feelsLike: "17",
        icon: "305",
        windSpeed: "14",
        humidity: "80",
      },
    };
    const upstream = vi.fn(async () => Response.json(qweatherBody));
    const app = routes(upstream, { qweatherKey: "qw-secret-key" });
    const response = await app.request(`/current?${point}&provider=qweather`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      providers: ["open-meteo", "qweather"],
      weather: {
        provider: "qweather",
        kind: "rain",
        isDay: true,
        observedAt: Date.parse("2026-01-01T08:00+08:00"),
        temperature: 18,
        feelsLike: 17,
        humidity: 80,
        windKmh: 14,
      },
    });
    const init = (upstream.mock.calls[0] as unknown[])[1] as RequestInit | undefined;
    expect((init?.headers as Record<string, string> | undefined)?.["X-QW-Api-Key"]).toBe("qw-secret-key");
  });

  it("reports Caiyun as defaultProvider on /providers whenever Caiyun token is configured", async () => {
    const app = routes(vi.fn(), keys);
    const res = await app.request("/providers");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      defaultProvider: "caiyun",
      providers: ["open-meteo", "caiyun", "openweather"],
    });
  });
});
