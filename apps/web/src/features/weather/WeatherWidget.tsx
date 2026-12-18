import { lazy, Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Moon, Snowflake, Sun } from "lucide-react";
import type {
  WeatherKind,
  WeatherNow,
  WeatherProvider,
  WeatherProvidersResponse,
} from "@beacon/shared";
import { apiClient } from "../../api/client";
import { useT } from "../../copy";
import { lucideIconProps, type LucideSize } from "../../lib/lucide";
import { useUiStore } from "../../hooks/useUiStore";
import {
  WEATHER_PREFS_EVENT,
  readWeatherPreferences,
  writeWeatherPreferences,
  type WeatherPreferences,
} from "./weather-prefs";
import "./weather.css";

export type { WeatherPreferences };

const WeatherPanel = lazy(() => import("./WeatherPanel"));
const Effects = lazy(() => import("./WeatherEffects").then(m => ({ default: m.WeatherEffects })));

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
  const [preferences, setPreferences] = useState(readWeatherPreferences);
  const [open, setOpen] = useState(false);
  const { provider, effect, place, providerPinned } = preferences;
  const { lat, lon } = place;
  const locale = useUiStore(s => s.locale);
  const t = useT();

  const { data: providersMeta } = useQuery({
    queryKey: ["weather-providers"],
    queryFn: ({ signal }) =>
      apiClient.get<WeatherProvidersResponse>("/api/weather/providers", { signal }),
    staleTime: 60_000,
    retry: 1,
  });

  // Follow the server's configured default provider (Caiyun by default when
  // configured) unless the user explicitly pinned another available source.
  const effectiveProvider: WeatherProvider = (() => {
    if (!providersMeta) return provider;
    if (providerPinned && providersMeta.providers.includes(provider)) {
      return provider;
    }
    return providersMeta.defaultProvider;
  })();

  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["weather", effectiveProvider, lat, lon],
    queryFn: ({ signal }) => apiClient.get<{ weather: WeatherNow; providers: WeatherProvider[] }>(
      `/api/weather/current?provider=${effectiveProvider}&lat=${lat}&lon=${lon}`, { signal },
    ),
    staleTime: 10 * 60_000, refetchInterval: 15 * 60_000, refetchOnWindowFocus: true, retry: 1,
  });

  // Sync live changes written from SettingsPanel.
  useEffect(() => {
    const onPrefs = () => setPreferences(readWeatherPreferences());
    window.addEventListener(WEATHER_PREFS_EVENT, onPrefs);
    return () => window.removeEventListener(WEATHER_PREFS_EVENT, onPrefs);
  }, []);

  const now = data?.weather;
  const kind = effect === "auto" ? now?.kind : effect;
  const name = place.name === "香港" && locale === "en" ? "Hong Kong" : place.name;
  const [layer, setLayer] = useState<Element | null>(null);
  useEffect(() => { setLayer(document.querySelector(".hp-sky")); }, []);
  const update = (next: WeatherPreferences) => {
    const withPin: WeatherPreferences = {
      ...next,
      providerPinned: next.provider !== preferences.provider ? true : next.providerPinned,
    };
    setPreferences(withPin);
    writeWeatherPreferences(withPin);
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
        <WeatherPanel
          preferences={{ ...preferences, provider: effectiveProvider }}
          onChange={update}
          onClose={() => setOpen(false)}
          weather={now}
          providers={data?.providers ?? providersMeta?.providers}
          isError={isError}
          pending={isFetching}
          onRetry={() => void refetch()}
        />
      </Suspense>}
      {layer && kind && kind !== "off" && createPortal(
        <Suspense fallback={null}>
          <Effects kind={kind} isDay={now?.isDay ?? false} />
        </Suspense>, layer,
      )}
    </div>
  );
}
