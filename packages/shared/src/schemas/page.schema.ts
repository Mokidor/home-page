import { z } from "zod";
import {
  idSchema,
  lucideIconNameSchema,
  positionSchema,
  slugSchema,
  timestampSchema,
} from "./common";

/** Full page entity as returned by the API. */
export const pageSchema = z.object({
  id: idSchema,
  slug: slugSchema,
  name: z.string().min(1),
  icon: lucideIconNameSchema.nullable(),
  position: positionSchema,
  isPrivate: z.boolean(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export const createPageSchema = z.object({
  name: z.string().min(1),
  slug: slugSchema.optional(),
  icon: lucideIconNameSchema.nullable().optional(),
  isPrivate: z.boolean().optional(),
});

export const updatePageSchema = z
  .object({
    name: z.string().min(1).optional(),
    slug: slugSchema.optional(),
    icon: lucideIconNameSchema.nullable().optional(),
    isPrivate: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "At least one field is required",
  });

export const pageResponseSchema = pageSchema;
