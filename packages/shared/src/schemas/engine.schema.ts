import { z } from "zod";
import {
  idSchema,
  lucideIconNameSchema,
  positionSchema,
  suggestKindSchema,
  urlTemplateSchema,
} from "./common";

/**
 * Bang token normalization (v3 fix).
 *
 * `parseBang` matches the BARE token (`!g ` for bang `g`), but users naturally
 * type the leading `!` into the settings field ("Bang 快捷符" is shown/used as
 * `!gh`). Saving `!gh` verbatim produced a bang that could only be triggered by
 * `!!gh ` — i.e. silently unusable. So strip leading `!` and surrounding space
 * here, once, at the contract boundary: server, client and import all inherit it.
 *
 * Internal whitespace is rejected rather than trimmed: `parseBang` splits on the
 * first space, so a bang containing one can never be matched as a whole token.
 */
export const bangTokenSchema = z
  .string()
  .transform((s) => s.trim().replace(/^!+/, "").trim())
  .refine((s) => s.length > 0, { message: "bang must not be empty" })
  .refine((s) => !/\s/.test(s), {
    message: "bang must not contain whitespace",
  })
  .refine((s) => s.length <= 32, { message: "bang must be 32 characters or fewer" });

/** Full engine entity as returned by the API. */
export const engineSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  urlTemplate: urlTemplateSchema,
  bang: z.string().min(1).nullable(),
  suggestKind: suggestKindSchema.nullable(),
  icon: lucideIconNameSchema.nullable(),
  position: positionSchema,
  isDefault: z.boolean(),
});

export const createEngineSchema = z.object({
  name: z.string().min(1),
  urlTemplate: urlTemplateSchema,
  bang: bangTokenSchema.nullable().optional(),
  suggestKind: suggestKindSchema.nullable().optional(),
  icon: lucideIconNameSchema.nullable().optional(),
  isDefault: z.boolean().optional(),
});

export const updateEngineSchema = z
  .object({
    name: z.string().min(1).optional(),
    urlTemplate: urlTemplateSchema.optional(),
    bang: bangTokenSchema.nullable().optional(),
    suggestKind: suggestKindSchema.nullable().optional(),
    icon: lucideIconNameSchema.nullable().optional(),
    isDefault: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "At least one field is required",
  });

export const engineResponseSchema = engineSchema;

/** Standalone field schema for property tests. */
export const engineUrlTemplateFieldSchema = urlTemplateSchema;
