import { z } from "zod";
import {
  httpUrlSchema,
  idSchema,
  linkIconTypeSchema,
  linkRaritySchema,
  linkSizeSchema,
  lucideIconNameSchema,
  positionSchema,
  slugSchema,
  suggestKindSchema,
  urlTemplateSchema,
} from "./common";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const EXPORT_FORMAT = "beacon.export" as const;
export const EXPORT_SCHEMA_VERSION = 1 as const;

/**
 * Single source of truth for the app version shown in the settings footer and
 * stamped into export bundles' `meta.appVersion` (v3 §E version unification).
 */
export const APP_VERSION = "0.2.0" as const;

/**
 * Soft caps for import entities (400 VALIDATION_FAILED).
 * Target payload <= ~800KB (20% headroom to 1MB hard limit).
 */
export const IMPORT_SOFT_LIMITS = {
  pages: 40,
  groups: 120,
  links: 600,
  engines: 32,
} as const;

// ---------------------------------------------------------------------------
// Export entity schemas (API shape: boolean, not DB 0/1)
// ---------------------------------------------------------------------------

export const exportPageSchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string().min(1),
  icon: lucideIconNameSchema.nullable(),
  position: positionSchema,
  isPrivate: z.boolean(),
});

export const exportGroupSchema = z.object({
  id: idSchema,
  pageId: idSchema,
  name: z.string().min(1),
  icon: lucideIconNameSchema.nullable(),
  position: positionSchema,
  collapsed: z.boolean(),
});

export const exportLinkSchema = z.object({
  id: idSchema,
  groupId: idSchema,
  title: z.string().min(1),
  url: httpUrlSchema,
  description: z.string().nullable(),
  iconType: linkIconTypeSchema,
  iconValue: z.string().nullable(),
  accent: z.string().nullable(),
  size: linkSizeSchema,
  rarity: linkRaritySchema.nullable().optional(),
  position: positionSchema,
});

export const exportEngineSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  urlTemplate: urlTemplateSchema,
  bang: z.string().min(1).nullable(),
  suggestKind: suggestKindSchema.nullable(),
  icon: lucideIconNameSchema.nullable(),
  position: positionSchema,
  isDefault: z.boolean(),
});

// ---------------------------------------------------------------------------
// Bundle schema
// ---------------------------------------------------------------------------

export const exportBundleSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_SCHEMA_VERSION),
  exportedAt: z.number().int().nonnegative(),
  meta: z
    .object({
      appVersion: z.string().optional(),
      sourceSchemaVersion: z.number().int().optional(),
    })
    .optional(),
  data: z.object({
    pages: z.array(exportPageSchema),
    groups: z.array(exportGroupSchema),
    links: z.array(exportLinkSchema),
    engines: z.array(exportEngineSchema).optional(),
    /** loose on wire; import re-validates per key via settingsValueSchemas */
    settings: z.record(z.string(), z.unknown()).optional(),
  }),
});

export type ExportBundle = z.infer<typeof exportBundleSchema>;
export type ExportPage = z.infer<typeof exportPageSchema>;
export type ExportGroup = z.infer<typeof exportGroupSchema>;
export type ExportLink = z.infer<typeof exportLinkSchema>;
export type ExportEngine = z.infer<typeof exportEngineSchema>;

// ---------------------------------------------------------------------------
// Import request schema
// ---------------------------------------------------------------------------

export const importStrategySchema = z.enum(["replace", "merge"]);
export const importIncludeSchema = z.enum(["tree", "engines", "settings"]);

export const importRequestSchema = z
  .object({
    bundle: exportBundleSchema,
    strategy: importStrategySchema.default("merge"),
    include: z.array(importIncludeSchema).min(1).default(["tree"]),
    /**
     * Required whenever strategy === "replace", for ANY include slice.
     * API seatbelt — not UI-only.
     */
    confirmReplace: z.literal(true).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.strategy === "replace" && v.confirmReplace !== true) {
      ctx.addIssue({
        code: "custom",
        message: "replace requires confirmReplace: true",
        path: ["confirmReplace"],
      });
    }
    if (v.include.includes("tree") && v.bundle.data.pages.length < 1) {
      ctx.addIssue({
        code: "custom",
        message: "tree import requires at least 1 page",
        path: ["bundle", "data", "pages"],
      });
    }
    if (v.include.includes("tree")) {
      const entityCollections = [
        ["pages", v.bundle.data.pages],
        ["groups", v.bundle.data.groups],
        ["links", v.bundle.data.links],
      ] as const;
      for (const [name, entities] of entityCollections) {
        const seen = new Set<number>();
        for (const entity of entities) {
          if (seen.has(entity.id)) {
            ctx.addIssue({
              code: "custom",
              message: `${name} contains duplicate id ${entity.id}`,
              path: ["bundle", "data", name],
            });
            break;
          }
          seen.add(entity.id);
        }
      }
    }
    if (v.include.includes("engines") && v.bundle.data.engines) {
      const seenIds = new Set<number>();
      const seenBangs = new Set<string>();
      for (const engine of v.bundle.data.engines) {
        if (seenIds.has(engine.id)) {
          ctx.addIssue({
            code: "custom",
            message: `engines contains duplicate id ${engine.id}`,
            path: ["bundle", "data", "engines"],
          });
          break;
        }
        seenIds.add(engine.id);
        if (engine.bang !== null) {
          if (seenBangs.has(engine.bang)) {
            ctx.addIssue({
              code: "custom",
              message: `engines contains duplicate bang ${engine.bang}`,
              path: ["bundle", "data", "engines"],
            });
            break;
          }
          seenBangs.add(engine.bang);
        }
      }
    }
    // Enforce soft limits (400 VALIDATION_FAILED)
    const d = v.bundle.data;
    if (d.pages.length > IMPORT_SOFT_LIMITS.pages) {
      ctx.addIssue({
        code: "custom",
        message: `pages exceed soft limit of ${IMPORT_SOFT_LIMITS.pages}`,
        path: ["bundle", "data", "pages"],
      });
    }
    if (d.groups.length > IMPORT_SOFT_LIMITS.groups) {
      ctx.addIssue({
        code: "custom",
        message: `groups exceed soft limit of ${IMPORT_SOFT_LIMITS.groups}`,
        path: ["bundle", "data", "groups"],
      });
    }
    if (d.links.length > IMPORT_SOFT_LIMITS.links) {
      ctx.addIssue({
        code: "custom",
        message: `links exceed soft limit of ${IMPORT_SOFT_LIMITS.links}`,
        path: ["bundle", "data", "links"],
      });
    }
    if (d.engines && d.engines.length > IMPORT_SOFT_LIMITS.engines) {
      ctx.addIssue({
        code: "custom",
        message: `engines exceed soft limit of ${IMPORT_SOFT_LIMITS.engines}`,
        path: ["bundle", "data", "engines"],
      });
    }
  });

export type ImportRequest = z.infer<typeof importRequestSchema>;
export type ImportStrategy = z.infer<typeof importStrategySchema>;
export type ImportInclude = z.infer<typeof importIncludeSchema>;

// ---------------------------------------------------------------------------
// Import response schema
// ---------------------------------------------------------------------------

export const importResponseSchema = z.object({
  ok: z.literal(true),
  strategy: importStrategySchema,
  counts: z.object({
    pages: z.number().int().nonnegative(),
    groups: z.number().int().nonnegative(),
    links: z.number().int().nonnegative(),
    engines: z.number().int().nonnegative().optional(),
    settings: z.number().int().nonnegative().optional(),
  }),
  note: z.string().optional(),
});

export type ImportResponse = z.infer<typeof importResponseSchema>;

// ---------------------------------------------------------------------------
// Engine defaults normalization (KD-13 / KD-13b)
// ---------------------------------------------------------------------------

/**
 * Ensures exactly one engine has isDefault=true.
 * - Multiple defaults: keep the first in array order, rest forced false.
 * - Zero defaults: the one with lowest position (ties: earlier in array) becomes default.
 */
export function normalizeEngineDefaults<
  T extends { isDefault?: boolean; position: number },
>(engines: T[]): T[] {
  const copy = engines.map((e) => ({ ...e, isDefault: e.isDefault === true }));
  if (copy.length === 0) return copy;
  const defaults = copy.filter((e) => e.isDefault);
  if (defaults.length === 0) {
    const winner = [...copy].sort((a, b) => a.position - b.position || 0)[0]!;
    winner.isDefault = true;
  } else if (defaults.length > 1) {
    let seen = false;
    for (const e of copy) {
      if (!e.isDefault) continue;
      if (!seen) {
        seen = true;
        continue;
      }
      e.isDefault = false;
    }
  }
  return copy;
}
