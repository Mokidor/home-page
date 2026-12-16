import { z } from "zod";

export const weatherProviderSchema = z.enum(["open-meteo", "caiyun", "openweather"]);
export type WeatherProvider = z.infer<typeof weatherProviderSchema>;

export const weatherPlaceSchema = z.object({
  name: z.string().min(1).max(180),
  area: z.string().max(320),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});
export type WeatherPlace = z.infer<typeof weatherPlaceSchema>;

export const weatherKindSchema = z.enum(["clear", "cloudy", "rain", "storm", "snow", "fog"]);
export type WeatherKind = z.infer<typeof weatherKindSchema>;

export interface WeatherNow {
  provider: WeatherProvider;
  kind: WeatherKind;
  isDay: boolean;
  temperature: number;
  feelsLike: number;
  humidity: number;
  windKmh: number;
  observedAt: number;
}
