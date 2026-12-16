import { lazy, Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Moon, Snowflake, Sun } from "lucide-react";
import { z } from "zod";
import {
  weatherKindSchema, weatherPlaceSchema, weatherProviderSchema,
  type WeatherKind, type WeatherNow, type WeatherProvider,
} from "@beacon/shared";
import { apiClient } from "../../api/client";
import { useT } from "../../copy";
import { lucideIconProps, type LucideSize } from "../../lib/lucide";
import { useUiStore } from "../../hooks/useUiStore";
import "./weather.css";

const WeatherPanel = lazy(() => import("./WeatherPanel"));
const Effects = lazy(() => import("./WeatherEffects").then(m => ({ default: m.WeatherEffects })));

const KEY = "beacon.weather.v1";
const prefsSchema = z.object({
  place: weatherPlaceSchema,
  provider: weatherProviderSchema,
  effect: z.union([z.literal("auto"), z.literal("off"), weatherKindSchema]),
});
export type WeatherPreferences = z.infer<typeof prefsSchema>;

function readPreferences(): WeatherPreferences {
  try {
    return prefsSchema.parse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    // No implicit geolocation. The default is just a city, not a GPS fix.
    return { place: { name: "香港", area: "", lat: 22.28, lon: 114.16 }, provider: "open-meteo", effect: "auto" };
  }
}

export function WeatherIcon({ kind, isDay, size = 20 }: {
  kind?: WeatherKind; isDay?: boolean; size?: LucideSize;
}) {
  const Icon = kind ? ({
    cloudy: Cloud, fog: CloudFog, rain: CloudRain, storm: CloudLightning,
    snow: Snowflake, clear: isDay ? Sun : Moon,
  })[kind] : CloudSun;
  return <Icon {...lucideIconProps(size)} aria-hidden />;
}

export function WeatherWidget() {
  const [preferences, setPreferences] = useState(readPreferences);
  const [open, setOpen] = useState(false);
  const { provider, effect, place } = preferences;
  const { lat, lon } = place;
  const locale = useUiStore(s => s.locale);
  const t = useT();
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["weather", provider, lat, lon],
    queryFn: ({ signal }) => apiClient.get<{ weather: WeatherNow; providers: WeatherProvider[] }>(
      `/api/weather/current?provider=${provider}&lat=${lat}&lon=${lon}`, { signal },
    ),
    staleTime: 10 * 60_000, refetchInterval: 15 * 60_000, refetchOnWindowFocus: true, retry: 1,
  });
  const now = data?.weather;
  const kind = effect === "auto" ? now?.kind : effect;
  const name = place.name === "香港" && locale === "en" ? "Hong Kong" : place.name;
  const [layer, setLayer] = useState<Element | null>(null);
  useEffect(() => { setLayer(document.querySelector(".hp-sky")); }, []);
  const update = (next: WeatherPreferences) => {
    setPreferences(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* session only */ }
  };

  return (
    <div className="hp-weather">
      <button type="button" className="hp-weather-open" aria-expanded={open}
        aria-haspopup="dialog" title={t("weather.title")} onClick={() => setOpen(!open)}>
        <WeatherIcon kind={now?.kind} isDay={now?.isDay} />
        <strong>{now ? `${Math.round(now.temperature)}°` : t("weather.short")}</strong>
        <span>{name}</span>
      </button>
      {open && <Suspense fallback={null}>
        <WeatherPanel preferences={preferences} onChange={update} onClose={() => setOpen(false)}
          weather={now} providers={data?.providers} isError={isError} pending={isFetching}
          onRetry={() => void refetch()} />
      </Suspense>}
      {layer && kind && kind !== "off" && createPortal(
        <Suspense fallback={null}>
          <Effects kind={kind} isDay={now?.isDay ?? false} />
        </Suspense>, layer,
      )}
    </div>
  );
}
