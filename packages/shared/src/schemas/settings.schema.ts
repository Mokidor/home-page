import { z } from "zod";
import { colorSchemeSchema, themePresetIdSchema } from "./common";
import { wallpaperConfigSchema } from "./wallpaper.schema";

/**
 * Guest presentation whitelist (including wallpaper, currently 8).
 * design.md §4.5 / experience-v2 §C.2.1.
 */
export const GUEST_SETTINGS_KEYS = [
  "schema_version",
  "preset",
  "color_scheme",
  "theme_tokens",
  "custom_css",
  "visitor_mode",
  "locale",
  "wallpaper",
] as const;

export type GuestSettingsKey = (typeof GUEST_SETTINGS_KEYS)[number];

/**
 * All client-visible settings keys (GET / bootstrap).
 * Password hash/salt live in the settings *table* for initialization checks
 * but are server-only (not declared here for PUT /api/settings).
 * Currently equal to GUEST_SETTINGS_KEYS (no admin-only client keys).
 */
export const SETTINGS_KEYS = [...GUEST_SETTINGS_KEYS] as const;

export type SettingsKey = (typeof SETTINGS_KEYS)[number];

/**
 * Keys accepted by PUT /api/settings.
 * `schema_version` is read-only (migrate/seed/health); not client-writable (R1).
 */
export const SETTINGS_WRITABLE_KEYS = [
  "preset",
  "color_scheme",
  "theme_tokens",
  "custom_css",
  "visitor_mode",
  "locale",
  "wallpaper",
] as const;

export type SettingsWritableKey = (typeof SETTINGS_WRITABLE_KEYS)[number];

/**
 * Server-only keys stored in the settings table (auth setup / isInitialized).
 * Not writable via PUT /api/settings Shared_Contract.
 */
export const SERVER_SETTINGS_KEYS = {
  ADMIN_PASSWORD_HASH: "admin_password_hash",
  ADMIN_PASSWORD_SALT: "admin_password_salt",
  WEATHER_CAIYUN_TOKEN: "weather_caiyun_token",
  WEATHER_QWEATHER_KEY: "weather_qweather_key",
  WEATHER_QWEATHER_HOST: "weather_qweather_host",
  WEATHER_OPENWEATHER_KEY: "weather_openweather_key",
  WEATHER_DEFAULT_PROVIDER: "weather_default_provider",
  VAULT_PASSPHRASE: "vault_passphrase",
  VAULT_ENABLED: "vault_enabled",
  VAULT_GROUP_NAME: "vault_group_name",
} as const;

export const guestSettingsKeySchema = z.enum(GUEST_SETTINGS_KEYS);
export const settingsKeySchema = z.enum(SETTINGS_KEYS);

/** Value shapes for each known settings key (after JSON parse). */
export const settingsValueSchemas = {
  schema_version: z.number().int().nonnegative(),
  preset: themePresetIdSchema,
  color_scheme: colorSchemeSchema,
  theme_tokens: z.record(z.string(), z.string()),
  custom_css: z.string().max(65536),
  visitor_mode: z.boolean(),
  locale: z.string().min(1),
  wallpaper: z.union([wallpaperConfigSchema, z.null()]),
} as const;

/**
 * PUT /api/settings body: partial writable keys only; unknown / read-only keys rejected (strict).
 * At least one key required. `schema_version` is intentionally omitted (read-only).
 */
export const settingsPutSchema = z
  .object({
    preset: settingsValueSchemas.preset.optional(),
    color_scheme: settingsValueSchemas.color_scheme.optional(),
    theme_tokens: settingsValueSchemas.theme_tokens.optional(),
    custom_css: settingsValueSchemas.custom_css.optional(),
    visitor_mode: settingsValueSchemas.visitor_mode.optional(),
    locale: settingsValueSchemas.locale.optional(),
    wallpaper: settingsValueSchemas.wallpaper.optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "At least one settings key is required",
  });

/**
 * Settings map returned by GET /api/settings or bootstrap (values JSON-decoded).
 * Keys may be a subset (guest filter) or the full declared set.
 */
export const settingsResponseSchema = z.record(z.string(), z.unknown());

/** Guest subset of settings (only whitelist keys present). */
export const guestSettingsResponseSchema = z
  .object({
    schema_version: settingsValueSchemas.schema_version.optional(),
    preset: settingsValueSchemas.preset.optional(),
    color_scheme: settingsValueSchemas.color_scheme.optional(),
    theme_tokens: settingsValueSchemas.theme_tokens.optional(),
    custom_css: settingsValueSchemas.custom_css.optional(),
    visitor_mode: settingsValueSchemas.visitor_mode.optional(),
    locale: settingsValueSchemas.locale.optional(),
    wallpaper: settingsValueSchemas.wallpaper.optional(),
  })
  .strict();

export const GUEST_SETTINGS_KEY_SET: ReadonlySet<string> = new Set(
  GUEST_SETTINGS_KEYS,
);

export const SETTINGS_KEY_SET: ReadonlySet<string> = new Set(SETTINGS_KEYS);

export const SETTINGS_WRITABLE_KEY_SET: ReadonlySet<string> = new Set(
  SETTINGS_WRITABLE_KEYS,
);
