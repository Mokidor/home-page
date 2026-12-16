import { Hono } from "hono";
import { z } from "zod";
import {
  ErrorCode, weatherPlaceSchema, weatherProviderSchema,
  type WeatherKind, type WeatherNow, type WeatherPlace, type WeatherProvider,
} from "@beacon/shared";
import type { AppDeps, AppEnv } from "../app";

const coordinates = z.object({
  lat: z.string().trim().min(1).pipe(z.coerce.number().min(-90).max(90)),
  lon: z.string().trim().min(1).pipe(z.coerce.number().min(-180).max(180)),
});
type Point = z.infer<typeof coordinates>;

const number = z.number().finite();
const meteo = z.object({ current: z.object({
  temperature_2m: number, apparent_temperature: number, is_day: z.union([z.literal(0), z.literal(1)]),
  relative_humidity_2m: number, wind_speed_10m: number, weather_code: number, time: number,
}) });
const caiyun = z.object({
  status: z.literal("ok"), server_time: number, tzshift: number,
  result: z.object({ realtime: z.object({
    temperature: number, apparent_temperature: number, humidity: number, skycon: z.string(),
    wind: z.object({ speed: number }),
  }) }),
});
const openWeather = z.object({
  dt: number, weather: z.array(z.object({ id: number, icon: z.string() })).nonempty(),
  main: z.object({ temp: number, feels_like: number, humidity: number }),
  wind: z.object({ speed: number }),
});

function meteoKind(code: number): WeatherKind {
  if (code >= 95) return "storm";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 51) return "rain";
  if (code === 45 || code === 48) return "fog";
  return code > 1 ? "cloudy" : "clear";
}

function caiyunKind(sky: string): WeatherKind {
  if (sky.includes("SNOW")) return "snow";
  // SAND_STORM obscures visibility but should not trigger rain and lightning.
  if (/HAZE|FOG|DUST|SAND/.test(sky)) return "fog";
  if (sky.includes("STORM") || sky.includes("THUNDER")) return "storm";
  if (sky.includes("RAIN")) return "rain";
  return sky.startsWith("CLEAR") ? "clear" : "cloudy";
}

function openWeatherKind(code: number): WeatherKind {
  if (code < 300) return "storm";
  if (code < 600) return "rain";
  if (code < 700) return "snow";
  if (code < 800) return "fog";
  return code === 800 ? "clear" : "cloudy";
}

type ReadJson = (url: string) => Promise<unknown>;

async function currentWeather(
  provider: WeatherProvider, { lat, lon }: Point, deps: AppDeps, read: ReadJson,
): Promise<WeatherNow> {
  if (provider === "caiyun") {
    const token = encodeURIComponent(deps.caiyunToken!);
    const data = caiyun.parse(await read(
      `https://api.caiyunapp.com/v2.6/${token}/${lon},${lat}/realtime?unit=metric`,
    ));
    const r = data.result.realtime;
    const hour = new Date((data.server_time + data.tzshift) * 1000).getUTCHours();
    return {
      provider, kind: caiyunKind(r.skycon), observedAt: data.server_time * 1000,
      isDay: r.skycon.endsWith("_DAY") || (!r.skycon.endsWith("_NIGHT") && hour >= 6 && hour < 18),
      temperature: r.temperature, feelsLike: r.apparent_temperature,
      humidity: Math.round(r.humidity * 100), windKmh: r.wind.speed,
    };
  }
  if (provider === "openweather") {
    const query = new URLSearchParams({
      lat: String(lat), lon: String(lon), units: "metric", appid: deps.openWeatherKey!,
    });
    const r = openWeather.parse(await read(`https://api.openweathermap.org/data/2.5/weather?${query}`));
    return {
      provider, kind: openWeatherKind(r.weather[0].id), observedAt: r.dt * 1000,
      isDay: r.weather[0].icon.endsWith("d"), temperature: r.main.temp,
      feelsLike: r.main.feels_like, humidity: r.main.humidity, windKmh: r.wind.speed * 3.6,
    };
  }
  const fields = "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m";
  const { current: r } = meteo.parse(await read(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${fields}&timeformat=unixtime`,
  ));
  return {
    provider, kind: meteoKind(r.weather_code), observedAt: r.time * 1000,
    isDay: r.is_day === 1, temperature: r.temperature_2m, feelsLike: r.apparent_temperature,
    humidity: r.relative_humidity_2m, windKmh: r.wind_speed_10m,
  };
}

// Photon returns longitude first. Keep the requested point for reverse lookups,
// even when the nearest named road is some distance from the device.
const feature = z.object({
  properties: z.record(z.unknown()),
  geometry: z.object({ coordinates: z.tuple([number, number]) }),
});
function placesFrom(data: unknown, point?: Point): WeatherPlace[] {
  const { features } = z.object({ features: z.array(z.unknown()) }).parse(data);
  const places: WeatherPlace[] = [];
  for (const raw of features) {
    const result = feature.safeParse(raw);
    if (!result.success) continue;
    const { properties: p, geometry } = result.data;
    const [lon, lat] = geometry.coordinates;
    const name = point ? p.street || p.name || p.locality || p.district || p.city : p.name || p.street;
    const parts = [p.state, p.city, p.county, p.district, p.locality, p.street]
      .filter((s): s is string => typeof s === "string" && s !== name && !!s);
    const area = [...new Set(parts)].join(" · ");
    const parsed = weatherPlaceSchema.safeParse({ name, area, ...(point ?? { lat, lon }) });
    if (parsed.success) places.push(parsed.data);
  }
  return places;
}

const cache = new Map<string, { at: number; value: WeatherNow }>();
const TTL = 10 * 60_000;

export function weatherRoutes(deps: AppDeps, fetchImpl: typeof fetch = fetch): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const read: ReadJson = async (url) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetchImpl(url, { signal: controller.signal, redirect: "error" });
      if (!res.ok) throw new Error("Weather service unavailable");
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  };
  const invalid = { error: "Invalid location or provider", code: ErrorCode.VALIDATION_FAILED };
  const unavailable = { error: "Weather service unavailable", code: ErrorCode.INTERNAL_ERROR };

  app.get("/places", async (c) => {
    const { q } = c.req.query();
    const coords = coordinates.safeParse(c.req.query());
    const point = q === undefined && coords.success ? coords.data : undefined;
    if (!point && (!q || q.trim().length < 2 || q.length > 100)) return c.json(invalid, 400);
    // Require a name before a suffix, so 市北区 and 镇江路 stay intact.
    const query = q?.trim()
      .replace(/(\p{Script=Han}+?(?:街道|[省市区區县縣镇鎮乡鄉]))(?=\p{Script=Han})/gu, "$1 ")
      .replace(/([路街巷道弄])(?=\d)/g, "$1 ") ?? "";
    const url = point
      ? `https://photon.komoot.io/reverse?lat=${point.lat}&lon=${point.lon}&limit=1`
      : `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6`;
    try {
      const places = placesFrom(await read(url), point);
      return c.json({ places }, 200, { "Cache-Control": "private, max-age=86400" });
    } catch {
      return c.json(unavailable, 502);
    }
  });

  app.get("/current", async (c) => {
    const coords = coordinates.safeParse(c.req.query());
    const parsed = weatherProviderSchema.safeParse(c.req.query("provider") ?? "open-meteo");
    if (!coords.success || !parsed.success) return c.json(invalid, 400);
    const provider = parsed.data;
    const providers: WeatherProvider[] = ["open-meteo"];
    if (deps.caiyunToken) providers.push("caiyun");
    if (deps.openWeatherKey) providers.push("openweather");
    if (!providers.includes(provider)) {
      return c.json({ error: "Weather provider not configured", code: ErrorCode.VALIDATION_FAILED }, 400);
    }
    const { lat, lon } = coords.data;
    const key = `${provider}:${lat}:${lon}`;
    const now = deps.now?.() ?? Date.now();
    const hit = cache.get(key);
    try {
      let weather: WeatherNow;
      if (hit && now >= hit.at && now - hit.at < TTL) {
        weather = hit.value;
      } else {
        weather = await currentWeather(provider, coords.data, deps, read);
        if (cache.size >= 128) cache.delete(cache.keys().next().value!);
        cache.set(key, { at: now, value: weather });
      }
      return c.json({ weather, providers }, 200, { "Cache-Control": "private, no-store" });
    } catch {
      // Provider errors can contain the request URL. Only return a generic error.
      return c.json(unavailable, 502);
    }
  });
  return app;
}
