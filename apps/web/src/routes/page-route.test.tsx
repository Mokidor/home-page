/**
 * PageRoute slug mapping (Property 44 / R17.6) plus the missing-slug fallback
 * required by R17.7. Rendered as static markup: PageRoute publishes the active
 * page through `data-page` and PageTabs marks the active record with
 * `aria-selected="true"` on `#hp-tab-<slug>`, so the markup is enough to read
 * back which page record became active.
 */

import { beforeEach, describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BootstrapResponse, Page } from "@beacon/shared";

import { BOOTSTRAP_KEY } from "../api/queries";
import { useUiStore } from "../hooks/useUiStore";
import { PageRoute } from "./PageRoute";

const NUM_RUNS = 100;
const now = 1_700_000_000_000;

/** Slug grammar from `packages/shared` slugSchema: lowercase, digits, hyphens. */
const slugArb = fc
  .array(fc.stringMatching(/^[a-z0-9]{1,6}$/), {
    minLength: 1,
    maxLength: 2,
  })
  .map((segments) => segments.join("-"));

/** Distinct slugs, each mapped to a page with a distinct position. */
const pagesArb = fc
  .uniqueArray(slugArb, { minLength: 1, maxLength: 6 })
  .chain((slugs) =>
    fc
      .uniqueArray(fc.integer({ min: -4096, max: 4096 }), {
        minLength: slugs.length,
        maxLength: slugs.length,
      })
      .map((positions) =>
        slugs.map(
          (slug, i): Page => ({
            id: i + 1,
            slug,
            name: `Page ${i + 1}`,
            icon: null,
            position: positions[i]!,
            isPrivate: false,
            createdAt: now,
            updatedAt: now,
          }),
        ),
      ),
  );

function bootstrapPayload(pages: readonly Page[]): BootstrapResponse {
  return {
    pages: pages.slice(),
    groups: [],
    links: [],
    engines: [],
    settings: {},
    authenticated: false,
    initialized: true,
  };
}

function renderRoute(pages: readonly Page[], requestedSlug: string): string {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  // Seed the single bootstrap source so no network happens during render.
  qc.setQueryData(BOOTSTRAP_KEY, bootstrapPayload(pages));

  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: qc },
      createElement(
        MemoryRouter,
        { initialEntries: [`/p/${requestedSlug}`] },
        createElement(
          Routes,
          null,
          createElement(Route, {
            path: "/p/:slug",
            element: createElement(PageRoute),
          }),
        ),
      ),
    ),
  );
}

/** Slug of the page PageRoute made active (`data-page` on the main element). */
function activeSlugOf(markup: string): string | null {
  const match = /data-page="([^"]*)"/.exec(markup);
  return match ? match[1]! : null;
}

/** Slug of the tab PageTabs marked selected, read back independently. */
function selectedTabSlugOf(markup: string): string | null {
  const match = /id="hp-tab-([^"]*)"[^>]*aria-selected="true"/.exec(markup);
  return match ? match[1]! : null;
}

function minPositionSlug(pages: readonly Page[]): string {
  return pages
    .slice()
    .sort((a, b) => a.position - b.position)[0]!.slug;
}

describe("PageRoute slug routing (R17.6, R17.7)", () => {
  beforeEach(() => {
    useUiStore.setState({
      editMode: false,
      editDragTarget: "links",
      activePageSlug: null,
      selectedEngineId: null,
    });
  });

  // Feature: beacon-web-mvp, Property 44: slug 路由映射
  it("Property 44: /p/:slug renders the page record whose slug matches exactly", () => {
    // Validates: Requirements 17.6
    fc.assert(
      fc.property(pagesArb, fc.nat(), (pages, pick) => {
        const requested = pages[pick % pages.length]!;
        const markup = renderRoute(pages, requested.slug);

        // Active page record is exactly the requested one, no transformation.
        expect(activeSlugOf(markup)).toBe(requested.slug);
        expect(selectedTabSlugOf(markup)).toBe(requested.slug);
        // The route echoes the raw param unchanged as well.
        expect(markup).toContain(`data-page-slug="${requested.slug}"`);
        // Existing slug: no "not found" notice.
        expect(markup).not.toContain("hp-slug-missing");
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: beacon-web-mvp, Property 44: slug 路由映射
  it("Property 44: unknown slug falls back to the min-position page and warns", () => {
    // Validates: Requirements 17.7
    fc.assert(
      fc.property(pagesArb, slugArb, (pages, unknownRaw) => {
        const taken = new Set(pages.map((p) => p.slug));
        const unknown = taken.has(unknownRaw) ? `${unknownRaw}-x9` : unknownRaw;
        fc.pre(!taken.has(unknown));

        const markup = renderRoute(pages, unknown);
        const fallback = minPositionSlug(pages);

        expect(activeSlugOf(markup)).toBe(fallback);
        expect(selectedTabSlugOf(markup)).toBe(fallback);
        expect(markup).toContain("hp-slug-missing");
        // Notice names the slug that was not found.
        expect(markup).toContain(unknown);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("unit: fallback picks the smallest position, not the first array entry", () => {
    const pages: Page[] = [
      {
        id: 1,
        slug: "work",
        name: "Work",
        icon: null,
        position: 3072,
        isPrivate: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 2,
        slug: "home",
        name: "Home",
        icon: null,
        position: 1024,
        isPrivate: false,
        createdAt: now,
        updatedAt: now,
      },
    ];

    const hit = renderRoute(pages, "work");
    expect(activeSlugOf(hit)).toBe("work");
    expect(hit).not.toContain("hp-slug-missing");

    const miss = renderRoute(pages, "nope");
    expect(activeSlugOf(miss)).toBe("home");
    expect(miss).toContain("hp-slug-missing");
    expect(miss).toContain("nope");
  });

  it("unit: no pages at all renders neither an active page nor a missing notice", () => {
    const markup = renderRoute([], "home");
    expect(activeSlugOf(markup)).toBe("");
    expect(markup).toContain('data-page-slug="home"');
    expect(markup).not.toContain("hp-slug-missing");
  });
});
