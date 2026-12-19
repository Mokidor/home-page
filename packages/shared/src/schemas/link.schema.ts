import { z } from "zod";
import {
  httpUrlSchema,
  idSchema,
  linkIconTypeSchema,
  linkRaritySchema,
  linkSizeSchema,
  positionSchema,
  timestampSchema,
} from "./common";

/** Full link entity as returned by the API. */
export const linkSchema = z.object({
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
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export const createLinkSchema = z.object({
  groupId: idSchema,
  title: z.string().min(1),
  url: httpUrlSchema,
  description: z.string().nullable().optional(),
  iconType: linkIconTypeSchema.optional(),
  iconValue: z.string().nullable().optional(),
  accent: z.string().nullable().optional(),
  size: linkSizeSchema.optional(),
  rarity: linkRaritySchema.nullable().optional(),
});

export const updateLinkSchema = z
  .object({
    groupId: idSchema.optional(),
    title: z.string().min(1).optional(),
    url: httpUrlSchema.optional(),
    description: z.string().nullable().optional(),
    iconType: linkIconTypeSchema.optional(),
    iconValue: z.string().nullable().optional(),
    accent: z.string().nullable().optional(),
    size: linkSizeSchema.optional(),
    rarity: linkRaritySchema.nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "At least one field is required",
  });

export const linkResponseSchema = linkSchema;

/** Standalone field schemas for property tests / partial validation. */
export const linkUrlFieldSchema = httpUrlSchema;
export const linkSizeFieldSchema = linkSizeSchema;
export const linkIconTypeFieldSchema = linkIconTypeSchema;
export const linkRarityFieldSchema = linkRaritySchema;
