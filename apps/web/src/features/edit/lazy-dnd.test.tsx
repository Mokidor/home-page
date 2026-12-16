/**
 * Runtime proof that the lazy @dnd-kit chunk resolves and renders drag shells.
 * @vitest-environment happy-dom
 *
 * The SSR tests only assert the shells are ABSENT under renderToStaticMarkup
 * (they render the Suspense fallback). This is the counterpart the perf refactor
 * needs: after a real client mount and the dynamic import() settles,
 * PageDragList / GroupDragList must actually swap their plain fallback for the
 * dnd-kit SortableItem shells. Without this, a broken lazy boundary (bad import
 * path, context throw, chunk that never resolves) would pass every existing test
 * yet leave edit mode dead in the browser.
 */

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Group, Page } from "@beacon/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DragSorter always calls useReorderMutation; stub it so no QueryClient is
// needed (these components own submit via onReorder anyway).
vi.mock("../../api/mutations", () => ({
  mutationErrorMessage: (err: unknown) =>
    err instanceof Error ? err.message : String(err),
  useReorderMutation: () => ({ isPending: false, mutate: vi.fn() }),
}));

const { GroupDragList } = await import("./GroupDragList");
const { PageDragList } = await import("./PageDragList");
// Preload the lazy inner chunks so React.lazy's import() hits the module cache
// and resolves on a microtask, instead of vitest transforming them on demand
// mid-test (which outruns the flush window and leaves the fallback showing).
await import("./GroupDragSorter");
await import("./PageDragSorter");

const now = 1_700_000_000_000;

const groups: Group[] = [
  { id: 1, pageId: 1, name: "Cloud", icon: null, position: 1024, collapsed: false, createdAt: now, updatedAt: now },
  { id: 2, pageId: 1, name: "Daily", icon: null, position: 2048, collapsed: false, createdAt: now, updatedAt: now },
];

const pages: Page[] = [
  { id: 1, name: "Home", slug: "home", icon: null, position: 1024, isPrivate: false, createdAt: now, updatedAt: now },
  { id: 2, name: "Work", slug: "work", icon: null, position: 2048, isPrivate: false, createdAt: now, updatedAt: now },
];

describe("lazy dnd chunk resolves at runtime", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    root = null;
    host?.remove();
    host = null;
  });

  /** Mount, then flush microtasks until the lazy import settles (or give up). */
  async function mountAndSettle(node: Parameters<Root["render"]>[0]) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(node);
    });
    // The dynamic import() resolves on a later microtask; pump a few rounds,
    // yielding to the macrotask queue too so React can commit the resolved lazy.
    for (let i = 0; i < 12; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    return host;
  }

  it("GroupDragList enabled: swaps plain list for sortable group shells", async () => {
    const el = await mountAndSettle(
      createElement(
        GroupDragList,
        {
          pageId: 1,
          groups,
          enabled: true,
          onReorder: vi.fn(),
          children: (g: Group) =>
            createElement("div", { key: g.id, "data-group-body": g.id }, g.name),
        } as never,
      ),
    );

    // The dnd branch rendered (not the plain fallback).
    expect(el.querySelector('[data-group-drag-list="true"]')).toBeTruthy();
    expect(el.querySelectorAll(".hp-sortable-group").length).toBe(2);
    expect(el.querySelectorAll('[data-drag-handle="true"]').length).toBe(2);
    // Children still render inside the shells.
    expect(el.querySelector('[data-group-body="1"]')).toBeTruthy();
    expect(el.querySelector('[data-group-body="2"]')).toBeTruthy();
  });

  it("GroupDragList disabled: stays on the plain (no-dnd) list", async () => {
    const el = await mountAndSettle(
      createElement(
        GroupDragList,
        {
          pageId: 1,
          groups,
          enabled: false,
          children: (g: Group) =>
            createElement("div", { key: g.id, "data-group-body": g.id }, g.name),
        } as never,
      ),
    );

    expect(el.querySelector('[data-group-drag-list="false"]')).toBeTruthy();
    expect(el.querySelector(".hp-sortable-group")).toBeNull();
    expect(el.querySelector('[data-drag-handle="true"]')).toBeNull();
    expect(el.querySelector('[data-group-body="1"]')).toBeTruthy();
  });

  it("PageDragList enabled: swaps plain tabs for sortable page shells", async () => {
    const el = await mountAndSettle(
      createElement(
        PageDragList,
        {
          pages,
          enabled: true,
          onReorder: vi.fn(),
          children: (p: Page) =>
            createElement("span", { key: p.id, "data-page-body": p.id }, p.name),
        } as never,
      ),
    );

    expect(el.querySelector('[data-page-drag-list="true"]')).toBeTruthy();
    expect(el.querySelectorAll(".hp-sortable-page").length).toBe(2);
    expect(el.querySelectorAll('[data-drag-handle="true"]').length).toBe(2);
    expect(el.querySelector('[data-page-body="1"]')).toBeTruthy();
  });
});
