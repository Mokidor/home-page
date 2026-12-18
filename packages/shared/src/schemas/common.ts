import { z } from "zod";

/** Absolute http/https URL (Property 9). */
export function isHttpOrHttpsAbsoluteUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Engine urlTemplate: must contain literal `{q}` and be a valid http(s) URL
 * when treated as a URL string (Property 10).
 */
export function isValidUrlTemplate(value: string): boolean {
  if (!value.includes("{q}")) return false;
  return isHttpOrHttpsAbsoluteUrl(value);
}

export const httpUrlSchema = z
  .string()
  .refine(isHttpOrHttpsAbsoluteUrl, {
    message: "URL must be an absolute http or https URL",
  });

export const urlTemplateSchema = z
  .string()
  .refine(isValidUrlTemplate, {
    message: "urlTemplate must be an absolute http/https URL containing {q}",
  });

/** Lucide icon name (PascalCase or kebab-case string). */
export const lucideIconNameSchema = z.string().min(1);

/** Positive integer id. */
export const idSchema = z.number().int().positive();

/** Sparse position integer. */
export const positionSchema = z.number().int();

/** Unix epoch milliseconds. */
export const timestampSchema = z.number().int().nonnegative();

/** Older imports used this prefix for staging pages hidden from every reader. */
export const TMP_IMPORT_SLUG_PREFIX = "tmp-import-";

/** Reserved page slug backing the passphrase-unlocked hidden group vault. */
export const VAULT_PAGE_SLUG = "beacon-vault-hidden";

/** Default search-box passphrase to open the hidden group when unconfigured. */
export const DEFAULT_VAULT_PASSPHRASE = "888";

/** Default display title of the hidden group. */
export const DEFAULT_VAULT_GROUP_NAME = "私密分组";

export function generateSlugFromName(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (slug.startsWith(TMP_IMPORT_SLUG_PREFIX) || slug === VAULT_PAGE_SLUG) {
    return `page-${slug}`;
  }
  return slug || "page";
}

/** Page slug: lowercase letters, digits, hyphens (no leading/trailing hyphen). */
export const slugSchema = z
  .string()
  .min(1)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: "slug must be lowercase letters, digits, and hyphens only",
  })
  .refine((slug) => !slug.startsWith(TMP_IMPORT_SLUG_PREFIX), {
    message: "The tmp-import- prefix is reserved",
  })
  .refine((slug) => slug !== VAULT_PAGE_SLUG, {
    message: "The beacon-vault-hidden slug is reserved",
  });

export const linkSizeSchema = z.enum(["1x", "2x"]);
export type LinkSize = z.infer<typeof linkSizeSchema>;

export const linkRaritySchema = z.enum(["N", "R", "SR", "SSR", "UR"]);
export type LinkRarity = z.infer<typeof linkRaritySchema>;

export const linkIconTypeSchema = z.enum(["favicon", "lucide", "custom"]);
export type LinkIconType = z.infer<typeof linkIconTypeSchema>;

export const themePresetIdSchema = z.enum(["aperture", "signal", "ledger"]);
export type ThemePresetId = z.infer<typeof themePresetIdSchema>;

export const colorSchemeSchema = z.enum(["auto", "dark", "light"]);
export type ColorScheme = z.infer<typeof colorSchemeSchema>;

export const suggestKindSchema = z.enum(["google", "bing", "baidu", "none"]);
export type SuggestKind = z.infer<typeof suggestKindSchema>;

export const reorderKindSchema = z.enum(["pages", "groups", "links", "engines"]);
export type ReorderKind = z.infer<typeof reorderKindSchema>;
