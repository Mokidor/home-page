import { z } from "zod";
import { idSchema, timestampSchema } from "./common";

/**
 * Custom-CSS revision history contract.
 *
 * The `css_revisions` table has existed since M1 but had no interface (design
 * §4 note: "本轮虽建表…对应的写入/回滚接口本轮不实现"). This adds it, because a
 * live CSS editor without an undo path is a foot-gun: `#hp-user` is the
 * highest-priority style node, so a bad rule can hide the very panel you would
 * use to fix it. `?safecss` handles the emergency; revisions handle the recovery.
 */

/** Keep the history bounded — enough to undo a bad session, not a whole archive. */
export const CSS_REVISION_LIMIT = 20;

/** Characters of CSS shown as a preview in the history list. */
export const CSS_REVISION_PREVIEW_CHARS = 80;

export const cssRevisionSchema = z.object({
  id: idSchema,
  createdAt: timestampSchema,
  /** First CSS_REVISION_PREVIEW_CHARS chars, whitespace-collapsed. */
  preview: z.string(),
  /** Full byte length of the stored CSS, for "empty vs large" context. */
  length: z.number().int().nonnegative(),
});

export type CssRevision = z.infer<typeof cssRevisionSchema>;

export const cssRevisionListSchema = z.object({
  revisions: z.array(cssRevisionSchema),
});

export type CssRevisionList = z.infer<typeof cssRevisionListSchema>;

/** POST /api/theme/css-revisions/:id/restore response. */
export const cssRestoreResponseSchema = z.object({
  ok: z.literal(true),
  /** The CSS now stored in settings.custom_css. */
  css: z.string(),
});

export type CssRestoreResponse = z.infer<typeof cssRestoreResponseSchema>;

/**
 * Collapse whitespace and clip to a preview length.
 * Pure so both the server (building rows) and tests can rely on it.
 */
export function cssPreview(
  css: string,
  chars: number = CSS_REVISION_PREVIEW_CHARS,
): string {
  const collapsed = css.replace(/\s+/g, " ").trim();
  return collapsed.length <= chars ? collapsed : `${collapsed.slice(0, chars)}…`;
}

/**
 * Ids to delete so that at most `limit` revisions remain, newest kept.
 * `rows` may arrive in any order; ties break on the larger id being newer.
 */
export function revisionIdsToPrune(
  rows: readonly { id: number; createdAt: number }[],
  limit: number = CSS_REVISION_LIMIT,
): number[] {
  const newestFirst = [...rows].sort(
    (a, b) => b.createdAt - a.createdAt || b.id - a.id,
  );
  return newestFirst.slice(limit).map((r) => r.id);
}
