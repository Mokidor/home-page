import { useEffect, useRef, useState, type FormEvent } from "react";
import { Crosshair, Droplets, Search, Thermometer, Wind, X } from "lucide-react";
import {
  weatherKindSchema, weatherPlaceSchema, weatherProviderSchema,
  type WeatherNow, type WeatherPlace, type WeatherProvider,
} from "@beacon/shared";
import { apiClient } from "../../api/client";
import { useT, type CopyKey } from "../../copy";
import { lucideIconProps } from "../../lib/lucide";
import { useUiStore } from "../../hooks/useUiStore";
import { WeatherIcon, type WeatherPreferences } from "./WeatherWidget";

const providersInfo = {
  caiyun: ["彩云天气", "https://www.caiyunapp.com/"],
  qweather: ["和风天气", "https://dev.qweather.com/"],
  openweather: ["OpenWeather", "https://openweathermap.org/"],
  "open-meteo": ["Open-Meteo", "https://open-meteo.com/"],
} as const;

export function parsePoint(text: string): WeatherPlace | null {
  const parts = text.trim().split(/[,，\s]+/);
  if (parts.length !== 2 || !parts.every(p => /^-?\d+(\.\d+)?$/.test(p))) return null;
  const [lat, lon] = parts.map(n => Number(Number(n).toFixed(4)));
  const parsed = weatherPlaceSchema.safeParse({ name: `${lat}, ${lon}`, area: "", lat, lon });
  return parsed.success ? parsed.data : null;
}

interface Props {
  preferences: WeatherPreferences;
  onChange: (prefs: WeatherPreferences) => void;
  onClose: () => void;
  weather?: WeatherNow;
  providers?: WeatherProvider[];
  isError: boolean;
  pending: boolean;
  onRetry: () => void;
}

export default function WeatherPanel({ preferences, onChange, onClose, weather, providers, isError, pending, onRetry }: Props) {
  const t = useT();
  const locale = useUiStore(s => s.locale);
  const dialog = useRef<HTMLDialogElement>(null);
  const [term, setTerm] = useState("");
  const [places, setPlaces] = useState<WeatherPlace[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<CopyKey | null>(null);
  const request = useRef<AbortController | null>(null);
  const { place, provider, effect } = preferences;
  const [label, source] = providersInfo[provider];

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => {
      request.current?.abort();
      node.close();
    };
  }, []);

  async function findPlaces(gps: boolean) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setWorking(true);
    setError(null);
    setPlaces([]);
    try {
      let point = parsePoint(term);
      if (gps) {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000,
          }),
        );
        if (signal.aborted) return;
        point = parsePoint(`${pos.coords.latitude},${pos.coords.longitude}`);
      }
      const params = point ? `lat=${point.lat}&lon=${point.lon}` : `q=${encodeURIComponent(term.trim())}`;
      const res = await apiClient.get<{ places: WeatherPlace[] }>(
        `/api/weather/places?${params}`, { signal },
      ).catch(err => {
        if (point) return { places: [] }; // Coordinates still work without a road label.
        throw err;
      });
      if (signal.aborted) return;
      if (res.places.length) setPlaces(res.places);
      else if (point) setPlaces([point]);
      else setError("weather.noMatch");
    } catch {
      if (!signal.aborted) setError(gps ? "weather.noGps" : "weather.searchFailed");
    } finally {
      if (!signal.aborted) setWorking(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (term.trim().length >= 2) void findPlaces(false);
  }

  return (
    <dialog ref={dialog} className="weather-panel" aria-label={t("weather.title")}
      onCancel={onClose} onClick={e => { if (e.target === dialog.current) onClose(); }}>
      <div className="weather-inner">
        <div className="weather-heading">
          <WeatherIcon kind={weather?.kind} isDay={weather?.isDay} size={24} />
          <div>
            <strong>{place.name === "香港" && locale === "en" ? "Hong Kong" : place.name}</strong>
            {place.area && <small>{place.area}</small>}
            <small>{weather ? `${Math.round(weather.temperature)}°C · ${t(`weather.${weather.kind}`)} · ${new Date(weather.observedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false })}` : pending ? t("setup.loading") : null}</small>
          </div>
          <button type="button" aria-label={t("form.cancel")} onClick={onClose}><X {...lucideIconProps(20)} aria-hidden /></button>
        </div>
        {weather && <div className="weather-values">
          <span><Thermometer {...lucideIconProps(16)} aria-hidden />{t("weather.feels")} {Math.round(weather.feelsLike)}°</span>
          <span><Droplets {...lucideIconProps(16)} aria-hidden />{weather.humidity}%</span>
          <span><Wind {...lucideIconProps(16)} aria-hidden />{Math.round(weather.windKmh)} km/h</span>
        </div>}
        {isError && <p role="alert">{t("weather.failed")} <button onClick={onRetry} disabled={pending}>{t("weather.retry")}</button></p>}
        <form onSubmit={onSubmit}>
          <input type="search" placeholder={t("weather.find")} aria-label={t("weather.find")}
            value={term} maxLength={100} onChange={e => { setTerm(e.target.value); setPlaces([]); setError(null); }}
            disabled={working} />
          <button aria-label={t("search.placeholder")} disabled={working || term.trim().length < 2}><Search {...lucideIconProps(20)} aria-hidden /></button>
          <button type="button" onClick={() => void findPlaces(true)} disabled={working}
            aria-label={t("weather.locate")} title={t("weather.locate")}><Crosshair {...lucideIconProps(20)} aria-hidden /></button>
        </form>
        {working && <small role="status">{t("setup.loading")}</small>}
        {error && <p role="alert">{t(error)}</p>}
        {places.length > 0 && <div className="weather-results">
          {places.map((p, index) => (
            <button key={index} onClick={() => {
              onChange({ ...preferences, place: p });
              setPlaces([]);
              setTerm("");
            }}>
              {p.name}<small>{p.area} · {p.lat.toFixed(4)}, {p.lon.toFixed(4)}</small>
            </button>
          ))}
        </div>}
        <small>{t("weather.precision")}</small>
        <label>{t("weather.source")}
          <select value={provider} onChange={e => onChange({ ...preferences, provider: weatherProviderSchema.parse(e.target.value) })}>
            {weatherProviderSchema.options.map(p => {
              const enabled = !providers || providers.includes(p);
              return <option key={p} value={p} disabled={!enabled}>
                {providersInfo[p][0]}{enabled ? "" : t("weather.needsKey")}
              </option>;
            })}
          </select>
        </label>
        <label>{t("weather.effects")}
          <select value={effect} onChange={e => onChange({ ...preferences, effect: e.target.value as WeatherPreferences["effect"] })}>
            {(["auto", ...weatherKindSchema.options, "off"] as const).map(k =>
              <option key={k} value={k}>{t(`weather.${k}`)}</option>)}
          </select>
        </label>
        <small className="weather-source">
          <a href={source} target="_blank" rel="noreferrer">{label}</a> · <a href="https://photon.komoot.io/" target="_blank" rel="noreferrer">Photon</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
        </small>
      </div>
    </dialog>
  );
}
