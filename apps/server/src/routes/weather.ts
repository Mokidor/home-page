import type { BatchItem } from "drizzle-orm/batch";
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { settings } from "@beacon/db";
import {
  ErrorCode,
  SERVER_SETTINGS_KEYS,
  weatherConfigPutSchema,
  weatherPlaceSchema,
  weatherProviderSchema,
  type WeatherConfigResponse,
  type WeatherKind,
  type WeatherNow,
  type WeatherPlace,
  type WeatherProvider,
  type WeatherSecretSource,
} from "@beacon/shared";

import type { AppDeps, AppEnv } from "../app";
import { checkFetchUrl } from "../lib/ssrf-guard";
import { requireAdmin } from "../middleware/auth";

export const DEFAULT_QWEATHER_HOST = "devapi.qweather.com";

const WEATHER_DB_KEYS = [
  SERVER_SETTINGS_KEYS.WEATHER_CAIYUN_TOKEN,
  SERVER_SETTINGS_KEYS.WEATHER_QWEATHER_KEY,
  SERVER_SETTINGS_KEYS.WEATHER_QWEATHER_HOST,
  SERVER_SETTINGS_KEYS.WEATHER_OPENWEATHER_KEY,
  SERVER_SETTINGS_KEYS.WEATHER_DEFAULT_PROVIDER,
] as const;

type SqliteBatch = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

const coordinates = z.object({
  lat: z.string().trim().min(1).pipe(z.coerce.number().min(-90).max(90)),
  lon: z.string().trim().min(1).pipe(z.coerce.number().min(-180).max(180)),
});
type Point = z.infer<typeof coordinates>;

const number = z.number().finite();
const numericStr = z.union([number, z.string().trim().min(1).pipe(z.coerce.number().finite())]);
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
const qweather = z.object({
  code: z.literal("200"),
  updateTime: z.string().optional(),
  now: z.object({
    obsTime: z.string(),
    temp: numericStr,
    feelsLike: numericStr,
    icon: z.string(),
    windSpeed: numericStr,
    humidity: numericStr,
  }),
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

const QWEATHER_NIGHT_ICONS = new Set(["150", "151", "152", "153", "350", "351", "456", "457"]);

function qweatherKind(iconCode: string): WeatherKind {
  const code = Number.parseInt(iconCode, 10);
  if (!Number.isFinite(code)) return "cloudy";
  if (code === 100 || code === 150) return "clear";
  if (code === 302 || code === 303 || code === 304) return "storm";
  if (code >= 300 && code < 400) return "rain";
  if (code >= 400 && code < 500) return "snow";
  if (code >= 500 && code < 600) return "fog";
  return "cloudy";
}

function openWeatherKind(code: number): WeatherKind {
  if (code < 300) return "storm";
  if (code < 600) return "rain";
  if (code < 700) return "snow";
  if (code < 800) return "fog";
  return code === 800 ? "clear" : "cloudy";
}

function parseStoredString(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "string") {
      const trimmed = parsed.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
    return null;
  } catch {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
}

function sanitizeQWeatherHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const host = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  if (!host || host.length > 253 || !/^[a-z0-9.-]+$/.test(host)) return null;
  if (!checkFetchUrl(`https://${host}/v7/weather/now`).ok) return null;
  return host;
}

interface ResolvedWeatherRuntime {
  caiyunToken: string | null;
  caiyunSource: WeatherSecretSource;
  qweatherKey: string | null;
  qweatherSource: WeatherSecretSource;
  qweatherHost: string;
  openWeatherKey: string | null;
  openWeatherSource: WeatherSecretSource;
  providers: WeatherProvider[];
  defaultProvider: WeatherProvider;
  savedDefaultProvider: WeatherProvider | null;
}

async function resolveWeatherRuntime(deps: AppDeps): Promise<ResolvedWeatherRuntime> {
  const dbMap = new Map<string, string>();
  if (deps.db) {
    try {
      const rows = await deps.db
        .select()
        .from(settings)
        .where(inArray(settings.key, [...WEATHER_DB_KEYS]));
      for (const row of rows) {
        dbMap.set(row.key, row.value);
      }
    } catch {
      // Fall back to env vars if a mock DB is not wired in unit tests.
    }
  }

  const dbCaiyun = parseStoredString(dbMap.get(SERVER_SETTINGS_KEYS.WEATHER_CAIYUN_TOKEN));
  const envCaiyun = deps.caiyunToken?.trim() || null;
  const caiyunToken = dbCaiyun ?? envCaiyun;
  const caiyunSource: WeatherSecretSource = dbCaiyun ? "settings" : envCaiyun ? "env" : "none";

  const dbQWeather = parseStoredString(dbMap.get(SERVER_SETTINGS_KEYS.WEATHER_QWEATHER_KEY));
  const envQWeather = deps.qweatherKey?.trim() || null;
  const qweatherKey = dbQWeather ?? envQWeather;
  const qweatherSource: WeatherSecretSource = dbQWeather ? "settings" : envQWeather ? "env" : "none";

  const dbHost = sanitizeQWeatherHost(
    parseStoredString(dbMap.get(SERVER_SETTINGS_KEYS.WEATHER_QWEATHER_HOST)),
  );
  const envHost = sanitizeQWeatherHost(deps.qweatherHost);
  const qweatherHost = dbHost ?? envHost ?? DEFAULT_QWEATHER_HOST;

  const dbOpenWeather = parseStoredString(dbMap.get(SERVER_SETTINGS_KEYS.WEATHER_OPENWEATHER_KEY));
  const envOpenWeather = deps.openWeatherKey?.trim() || null;
  const openWeatherKey = dbOpenWeather ?? envOpenWeather;
  const openWeatherSource: WeatherSecretSource = dbOpenWeather
    ? "settings"
    : envOpenWeather
      ? "env"
      : "none";

  // Keep open-meteo first for compatibility with existing provider order assertions.
  const providers: WeatherProvider[] = ["open-meteo"];
  if (caiyunToken) providers.push("caiyun");
  if (qweatherKey) providers.push("qweather");
  if (openWeatherKey) providers.push("openweather");

  const savedRaw = parseStoredString(dbMap.get(SERVER_SETTINGS_KEYS.WEATHER_DEFAULT_PROVIDER));
  const savedParsed = weatherProviderSchema.safeParse(savedRaw);
  const savedDefaultProvider = savedParsed.success ? savedParsed.data : null;

  let defaultProvider: WeatherProvider = "open-meteo";
  if (savedDefaultProvider && providers.includes(savedDefaultProvider)) {
    defaultProvider = savedDefaultProvider;
  } else if (providers.includes("caiyun")) {
    defaultProvider = "caiyun";
  } else if (providers.includes("qweather")) {
    defaultProvider = "qweather";
  } else if (providers.includes("openweather")) {
    defaultProvider = "openweather";
  }

  return {
    caiyunToken,
    caiyunSource,
    qweatherKey,
    qweatherSource,
    qweatherHost,
    openWeatherKey,
    openWeatherSource,
    providers,
    defaultProvider,
    savedDefaultProvider,
  };
}

function toConfigResponse(rt: ResolvedWeatherRuntime): WeatherConfigResponse {
  return {
    defaultProvider: rt.defaultProvider,
    providers: rt.providers,
    caiyun: { configured: rt.caiyunToken !== null, source: rt.caiyunSource },
    qweather: {
      configured: rt.qweatherKey !== null,
      source: rt.qweatherSource,
      host: rt.qweatherHost,
    },
    openweather: {
      configured: rt.openWeatherKey !== null,
      source: rt.openWeatherSource,
    },
  };
}

type ReadJson = (url: string, headers?: Record<string, string>) => Promise<unknown>;

async function currentWeather(
  provider: WeatherProvider,
  { lat, lon }: Point,
  rt: ResolvedWeatherRuntime,
  read: ReadJson,
): Promise<WeatherNow> {
  if (provider === "caiyun") {
    const token = encodeURIComponent(rt.caiyunToken!);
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
  if (provider === "qweather") {
    const location = `${lon.toFixed(2)},${lat.toFixed(2)}`;
    const url = `https://${rt.qweatherHost}/v7/weather/now?location=${encodeURIComponent(location)}`;
    if (!checkFetchUrl(url).ok) throw new Error("Blocked QWeather host");
    const data = qweather.parse(
      await read(url, { "X-QW-Api-Key": rt.qweatherKey! }),
    );
    const r = data.now;
    const parsedTime = Date.parse(r.obsTime);
    return {
      provider,
      kind: qweatherKind(r.icon),
      observedAt: Number.isFinite(parsedTime) ? parsedTime : Date.now(),
      isDay: !QWEATHER_NIGHT_ICONS.has(r.icon),
      temperature: r.temp,
      feelsLike: r.feelsLike,
      humidity: Math.round(r.humidity),
      windKmh: r.windSpeed,
    };
  }
  if (provider === "openweather") {
    const query = new URLSearchParams({
      lat: String(lat), lon: String(lon), units: "metric", appid: rt.openWeatherKey!,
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
  const read: ReadJson = async (url, headers) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetchImpl(url, {
        signal: controller.signal,
        redirect: "error",
        ...(headers ? { headers } : {}),
      });
      if (!res.ok) throw new Error("Weather service unavailable");
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  };
  const invalid = { error: "Invalid location or provider", code: ErrorCode.VALIDATION_FAILED };
  const unavailable = { error: "Weather service unavailable", code: ErrorCode.INTERNAL_ERROR };

  /** Public non-secret list of enabled providers + site default provider. */
  app.get("/providers", async (c) => {
    const rt = await resolveWeatherRuntime(deps);
    return c.json(
      { defaultProvider: rt.defaultProvider, providers: rt.providers },
      200,
      { "Cache-Control": "private, no-store" },
    );
  });

  /** Admin weather API configuration status (never echoes raw API secrets). */
  app.get("/config", requireAdmin, async (c) => {
    const rt = await resolveWeatherRuntime(deps);
    return c.json(toConfigResponse(rt), 200, { "Cache-Control": "private, no-store" });
  });

  /** Admin weather API configuration update (D1/SQLite db.batch). */
  app.put("/config", requireAdmin, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        { error: "Invalid JSON body", code: ErrorCode.VALIDATION_FAILED },
        400,
      );
    }

    const parsed = weatherConfigPutSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: "Validation failed",
          code: ErrorCode.VALIDATION_FAILED,
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
        400,
      );
    }

    const input = parsed.data;
    if (typeof input.qweatherHost === "string" && input.qweatherHost.length > 0) {
      if (!sanitizeQWeatherHost(input.qweatherHost)) {
        return c.json(
          { error: "Invalid QWeather API host", code: ErrorCode.VALIDATION_FAILED },
          400,
        );
      }
    }

    const stmts: BatchItem<"sqlite">[] = [];
    const queueStringKey = (key: string, val: string | null | undefined) => {
      if (val === undefined) return;
      const trimmed = val === null ? "" : val.trim();
      if (trimmed.length === 0) {
        stmts.push(deps.db.delete(settings).where(eq(settings.key, key)));
      } else {
        const encoded = JSON.stringify(trimmed);
        stmts.push(
          deps.db
            .insert(settings)
            .values({ key, value: encoded })
            .onConflictDoUpdate({ target: settings.key, set: { value: encoded } }),
        );
      }
    };

    queueStringKey(SERVER_SETTINGS_KEYS.WEATHER_CAIYUN_TOKEN, input.caiyunToken);
    queueStringKey(SERVER_SETTINGS_KEYS.WEATHER_QWEATHER_KEY, input.qweatherKey);
    queueStringKey(
      SERVER_SETTINGS_KEYS.WEATHER_QWEATHER_HOST,
      typeof input.qweatherHost === "string" && input.qweatherHost.trim().length > 0
        ? sanitizeQWeatherHost(input.qweatherHost)
        : input.qweatherHost,
    );
    queueStringKey(SERVER_SETTINGS_KEYS.WEATHER_OPENWEATHER_KEY, input.openWeatherKey);

    if (input.defaultProvider !== undefined) {
      queueStringKey(SERVER_SETTINGS_KEYS.WEATHER_DEFAULT_PROVIDER, input.defaultProvider);
    } else if (typeof input.caiyunToken === "string" && input.caiyunToken.trim().length > 0) {
      const before = await resolveWeatherRuntime(deps);
      if (!before.savedDefaultProvider) {
        queueStringKey(SERVER_SETTINGS_KEYS.WEATHER_DEFAULT_PROVIDER, "caiyun");
      }
    }

    if (stmts.length > 0) {
      await deps.db.batch(stmts as SqliteBatch);
      cache.clear();
    }

    const updated = await resolveWeatherRuntime(deps);
    return c.json(toConfigResponse(updated), 200, { "Cache-Control": "private, no-store" });
  });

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
    const rt = await resolveWeatherRuntime(deps);
    const rawProvider = c.req.query("provider");
    const parsed = weatherProviderSchema.safeParse(rawProvider ?? "open-meteo");
    if (!coords.success || !parsed.success) return c.json(invalid, 400);
    const provider = parsed.data;
    const providers = rt.providers;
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
        weather = await currentWeather(provider, coords.data, rt, read);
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
