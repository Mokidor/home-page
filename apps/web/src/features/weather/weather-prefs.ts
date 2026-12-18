import { z } from "zod";
import {
  weatherKindSchema,
  weatherPlaceSchema,
  weatherProviderSchema,
  type WeatherProvider,
} from "@beacon/shared";

export const WEATHER_PREFS_KEY = "beacon.weather.v1";
export const WEATHER_PREFS_EVENT = "beacon:weather-prefs";

const prefsSchema = z.object({
  place: weatherPlaceSchema,
  provider: weatherProviderSchema,
  effect: z.union([z.literal("auto"), z.literal("off"), weatherKindSchema]),
  providerPinned: z.boolean().optional(),
});

export type WeatherPreferences = z.infer<typeof prefsSchema>;

export function readWeatherPreferences(): WeatherPreferences {
  try {
    return prefsSchema.parse(
      JSON.parse(localStorage.getItem(WEATHER_PREFS_KEY) ?? "null"),
    );
  } catch {
    // No implicit geolocation. The default is just a city, not a GPS fix.
    return {
      place: { name: "香港", area: "", lat: 22.28, lon: 114.16 },
      provider: "open-meteo",
      effect: "auto",
      providerPinned: false,
    };
  }
}

export function writeWeatherPreferences(next: WeatherPreferences): void {
  try {
    localStorage.setItem(WEATHER_PREFS_KEY, JSON.stringify(next));
  } catch {
    // session only
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(WEATHER_PREFS_EVENT, { detail: next }));
  }
}

export function setPreferredWeatherProvider(
  provider: WeatherProvider,
  pinned = false,
): WeatherPreferences {
  const current = readWeatherPreferences();
  const next: WeatherPreferences = {
    ...current,
    provider,
    providerPinned: pinned,
  };
  writeWeatherPreferences(next);
  return next;
}
