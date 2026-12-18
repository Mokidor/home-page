import { z } from "zod";

export const weatherProviderSchema = z.enum([
  "caiyun",
  "qweather",
  "openweather",
  "open-meteo",
]);
export type WeatherProvider = z.infer<typeof weatherProviderSchema>;

export const weatherPlaceSchema = z.object({
  name: z.string().min(1).max(180),
  area: z.string().max(320),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});
export type WeatherPlace = z.infer<typeof weatherPlaceSchema>;

export const weatherKindSchema = z.enum([
  "clear",
  "cloudy",
  "rain",
  "storm",
  "snow",
  "fog",
]);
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

export type WeatherSecretSource = "settings" | "env" | "none";

export interface WeatherProviderSecretStatus {
  configured: boolean;
  source: WeatherSecretSource;
}

export interface WeatherQWeatherStatus extends WeatherProviderSecretStatus {
  host: string;
}

export interface WeatherConfigResponse {
  defaultProvider: WeatherProvider;
  providers: WeatherProvider[];
  caiyun: WeatherProviderSecretStatus;
  qweather: WeatherQWeatherStatus;
  openweather: WeatherProviderSecretStatus;
}

export interface WeatherProvidersResponse {
  defaultProvider: WeatherProvider;
  providers: WeatherProvider[];
}

const secretFieldSchema = z
  .string()
  .trim()
  .max(256)
  .refine((v) => !/[\r\n\0]/.test(v), "Invalid secret characters");

const hostFieldSchema = z
  .string()
  .trim()
  .max(253)
  .refine(
    (v) => v === "" || /^[a-z0-9.-]+$/i.test(v),
    "Invalid API host",
  );

export const weatherConfigPutSchema = z
  .object({
    defaultProvider: weatherProviderSchema.optional(),
    caiyunToken: z.union([secretFieldSchema, z.null()]).optional(),
    qweatherKey: z.union([secretFieldSchema, z.null()]).optional(),
    qweatherHost: z.union([hostFieldSchema, z.null()]).optional(),
    openWeatherKey: z.union([secretFieldSchema, z.null()]).optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "At least one weather config field is required",
  });

export type WeatherConfigPutInput = z.infer<typeof weatherConfigPutSchema>;
