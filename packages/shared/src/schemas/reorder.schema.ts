import { z } from "zod";
import { idSchema, positionSchema, reorderKindSchema } from "./common";

export const reorderItemSchema = z.object({
  id: idSchema,
  position: positionSchema,
  /** New parent id when moving across parents; omit or null to keep current. */
  parentId: idSchema.nullable().optional(),
});

/** PATCH /api/reorder body (R15.4 / R15.5). */
export const reorderRequestSchema = z.object({
  kind: reorderKindSchema,
  items: z.array(reorderItemSchema).min(1),
});

/** Aligns with design §4.1 / routes/reorder.ts: `{ updated: number }`. */
export const reorderResponseSchema = z.object({
  updated: z.number().int().nonnegative(),
});
