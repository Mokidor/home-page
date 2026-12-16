import { z } from "zod";
import {
  idSchema,
  lucideIconNameSchema,
  positionSchema,
  timestampSchema,
} from "./common";

/** Full group entity as returned by the API. */
export const groupSchema = z.object({
  id: idSchema,
  pageId: idSchema,
  name: z.string().min(1),
  icon: lucideIconNameSchema.nullable(),
  position: positionSchema,
  collapsed: z.boolean(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export const createGroupSchema = z.object({
  pageId: idSchema,
  name: z.string().min(1),
  icon: lucideIconNameSchema.nullable().optional(),
  collapsed: z.boolean().optional(),
});

export const updateGroupSchema = z
  .object({
    pageId: idSchema.optional(),
    name: z.string().min(1).optional(),
    icon: lucideIconNameSchema.nullable().optional(),
    collapsed: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "At least one field is required",
  });

export const groupResponseSchema = groupSchema;
