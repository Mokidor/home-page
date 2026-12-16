/**
 * PageTabs edit affordances (G7 / R20.2 / R17.3).
 * Guest: no extra controls in DOM. Admin+editMode: add/edit only.
 */

import { describe, expect, it, beforeEach, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Page } from "@beacon/shared";

import { useUiStore } from "../../hooks/useUiStore";
import {
  PageTabs,
  requestCreatePage,
  requestEditPage,
} from "./PageTabs";

const now = 1_700_000_000_000;

function basePage(
  overrides: Partial<Page> & Pick<Page, "id" | "name" | "slug">,
): Page {
  return {
    icon: null,
    position: 1024,
    isPrivate: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const samplePages: Page[] = [
  basePage({ id: 1, name: "Home", slug: "home", position: 1024 }),
  basePage({ id: 2, name: "Work", slug: "work", position: 2048 }),
];

function wrap(node: ReactNode, route = "/p/home"): string {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: qc },
      createElement(
        MemoryRouter,
        { initialEntries: [route] },
        node,
      ),
    ),
  );
}

describe("PageTabs guest / edit DOM (R20.2, G7)", () => {
  beforeEach(() => {
    useUiStore.setState({
      editMode: false,
      editDragTarget: "links",
      activePageSlug: null,
      selectedEngineId: null,
    });
  });

  it("guest: no add/edit controls even if editMode is true", () => {
    const html = wrap(
      createElement(PageTabs, {
        pages: samplePages,
        authenticated: false,
        editMode: true,
      }),
    );
    expect(html).toContain("hp-tab");
    expect(html).toContain("Home");
    expect(html).toContain("Work");
    expect(html).not.toContain("data-edit-controls");
    expect(html).not.toContain("新建页面");
    expect(html).not.toContain("编辑页面");
    expect(html).not.toContain("data-action");
  });

  it("poker-card: each tab renders a corner rank index + label span", () => {
    const html = wrap(
      createElement(PageTabs, {
        pages: samplePages,
        authenticated: false,
        editMode: false,
      }),
    );
    // Label wrapper carries the page name.
    expect(html).toContain("hp-tab-label");
    expect(html).toContain("Home");
    expect(html).toContain("Work");
    // Corner rank index = first grapheme of the name (Home -> H, Work -> W),
    // hidden from a11y tree. Wiring these spans is what makes the cursor-
    // following liquid highlight + card rank actually render.
    expect(html).toContain("hp-tab-index");
    expect(html).toContain(">H</span>");
    expect(html).toContain(">W</span>");
  });

  it("admin editMode off: no page edit affordances in DOM", () => {
    const html = wrap(
      createElement(PageTabs, {
        pages: samplePages,
        authenticated: true,
        editMode: false,
      }),
    );
    expect(html).toContain("Home");
    expect(html).not.toContain("data-edit-controls");
    expect(html).not.toContain("新建页面");
    expect(html).not.toContain("编辑页面 Home");
  });

  it("admin editMode on: add + per-page edit controls present", () => {
    const html = wrap(
      createElement(PageTabs, {
        pages: samplePages,
        authenticated: true,
        editMode: true,
      }),
    );
    expect(html).toContain('data-edit-controls="true"');
    expect(html).toContain('aria-label="新建页面"');
    expect(html).toContain('data-action="create-page"');
    expect(html).toContain('aria-label="编辑页面 Home"');
    expect(html).toContain('aria-label="编辑页面 Work"');
    expect(html).toContain('data-action="edit-page"');
    expect(html).toContain('data-page-id="1"');
    expect(html).toContain('data-page-id="2"');
    // Tab role buttons remain for navigation / underline target
    expect(html).toContain('role="tab"');
    expect(html).toContain("hp-tabs-underline");
  });

  it("admin editMode on empty pages: only add control", () => {
    const html = wrap(
      createElement(PageTabs, {
        pages: [],
        authenticated: true,
        editMode: true,
      }),
    );
    expect(html).toContain('data-empty="true"');
    expect(html).toContain('aria-label="新建页面"');
    expect(html).toContain("data-edit-controls");
    expect(html).not.toContain("编辑页面");
  });

  it("guest empty pages: bare empty nav, no controls", () => {
    const html = wrap(
      createElement(PageTabs, {
        pages: [],
        authenticated: false,
        editMode: true,
      }),
    );
    expect(html).toContain('data-empty="true"');
    expect(html).not.toContain("data-edit-controls");
    expect(html).not.toContain("新建页面");
  });

  it("admin editMode + links target: no page-drag shells (underline path)", () => {
    const html = wrap(
      createElement(PageTabs, {
        pages: samplePages,
        authenticated: true,
        editMode: true,
        editDragTarget: "links",
      }),
    );
    expect(html).toContain('data-page-sort="false"');
    expect(html).not.toContain("data-page-drag-list");
    expect(html).not.toContain("hp-sortable-page");
    expect(html).not.toContain('data-drag-handle="true"');
    expect(html).toContain("hp-tabs-underline");
    expect(html).toContain('role="tab"');
  });

  it("admin editMode + pages target prop: page-sort flag without mounting dnd in SSR", () => {
    // PageDragList enables DragSorter only when enabled; we assert the gate
    // flag and that guest never gets it. Full dnd-kit mount is client-only.
    const html = wrap(
      createElement(PageTabs, {
        pages: samplePages,
        authenticated: true,
        editMode: true,
        editDragTarget: "pages",
      }),
    );
    // data-page-sort reflects the gate; SSR may or may not fully render dnd-kit.
    expect(html).toContain('data-page-sort="true"');
    expect(html).toContain('role="tab"');
    expect(html).toContain("Home");
  });

  it("guest never page-sorts even with pages drag target", () => {
    const html = wrap(
      createElement(PageTabs, {
        pages: samplePages,
        authenticated: false,
        editMode: true,
        editDragTarget: "pages",
      }),
    );
    expect(html).toContain('data-page-sort="false"');
    expect(html).not.toContain("data-page-drag-list");
    expect(html).not.toContain("data-edit-controls");
  });
});

describe("PageTabs CustomEvent helpers", () => {
  /** Node vitest has no DOM window — stub a minimal EventTarget. */
  function installWindowStub() {
    const listeners = new Map<string, Set<EventListener>>();
    const stub = {
      addEventListener(type: string, fn: EventListener) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: EventListener) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(event: Event) {
        for (const fn of listeners.get(event.type) ?? []) {
          fn(event);
        }
        return true;
      },
    };
    vi.stubGlobal("window", stub);
    return stub;
  }

  it("requestCreatePage dispatches beacon:create-page", () => {
    installWindowStub();
    const spy = vi.fn();
    window.addEventListener("beacon:create-page", spy);
    requestCreatePage();
    window.removeEventListener("beacon:create-page", spy);
    expect(spy).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("requestEditPage dispatches beacon:edit-page with detail.page", () => {
    installWindowStub();
    const page = samplePages[0]!;
    let received: Page | undefined;
    const handler = (e: Event) => {
      received = (e as CustomEvent<{ page?: Page }>).detail?.page;
    };
    window.addEventListener("beacon:edit-page", handler);
    requestEditPage(page);
    window.removeEventListener("beacon:edit-page", handler);
    expect(received).toEqual(page);
    vi.unstubAllGlobals();
  });
});
