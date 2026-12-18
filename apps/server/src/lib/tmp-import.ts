/**
 * Reserved `tmp-import-*` page slugs (design experience-v2 §D.4.1 / KD-23).
 *
 * Current tree replace is atomic (single db.batch, see routes/import.ts), so it
 * never creates staged `tmp-import-*` rows. The prefix stays reserved because:
 *   1. databases written by earlier staged-replace builds may still hold
 *      leftovers from an interrupted import;
 *   2. a user could hand-craft such a slug through the pages API.
 * Filtering therefore lives on every read path that renders the site
 * (bootstrap + export), not only on export, so a leftover tree can never be
 * presented as real user data. A successful tree replace deletes leftovers
 * because it deletes every pre-existing page id.
 */

import { TMP_IMPORT_SLUG_PREFIX, VAULT_PAGE_SLUG } from "@beacon/shared";

export function isTmpImportSlug(slug: string): boolean {
  return slug.startsWith(TMP_IMPORT_SLUG_PREFIX);
}

export function isVaultPageSlug(slug: string): boolean {
  return slug === VAULT_PAGE_SLUG;
}

export function isReservedPageSlug(slug: string): boolean {
  return isTmpImportSlug(slug) || isVaultPageSlug(slug);
}

function excludePagesByPredicate<
  P extends { id: number; slug: string },
  G extends { id: number; pageId: number },
  L extends { groupId: number },
>(
  tree: { pages: P[]; groups: G[]; links: L[] },
  shouldExclude: (slug: string) => boolean,
): { pages: P[]; groups: G[]; links: L[] } {
  const keptPages = tree.pages.filter((p) => !shouldExclude(p.slug));
  if (keptPages.length === tree.pages.length) {
    return { pages: tree.pages, groups: tree.groups, links: tree.links };
  }
  const keptPageIds = new Set(keptPages.map((p) => p.id));
  const keptGroups = tree.groups.filter((g) => keptPageIds.has(g.pageId));
  const keptGroupIds = new Set(keptGroups.map((g) => g.id));
  return {
    pages: keptPages,
    groups: keptGroups,
    links: tree.links.filter((l) => keptGroupIds.has(l.groupId)),
  };
}

/**
 * Drop `tmp-import-*` pages and every group/link underneath them.
 * Pure; input arrays are not mutated.
 */
export function excludeTmpImportTree<
  P extends { id: number; slug: string },
  G extends { id: number; pageId: number },
  L extends { groupId: number },
>(tree: {
  pages: P[];
  groups: G[];
  links: L[];
}): { pages: P[]; groups: G[]; links: L[] } {
  return excludePagesByPredicate(tree, isTmpImportSlug);
}

/**
 * Drop both `tmp-import-*` staging pages and the hidden vault page
 * (`beacon-vault-hidden`) plus all groups/links underneath them.
 */
export function excludeReservedTree<
  P extends { id: number; slug: string },
  G extends { id: number; pageId: number },
  L extends { groupId: number },
>(tree: {
  pages: P[];
  groups: G[];
  links: L[];
}): { pages: P[]; groups: G[]; links: L[] } {
  return excludePagesByPredicate(tree, isReservedPageSlug);
}
