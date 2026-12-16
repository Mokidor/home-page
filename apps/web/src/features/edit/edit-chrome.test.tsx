/**
 * EditChrome guest vs admin toolbar + drag-target buttons (task 13).
 * Lightweight: no full dnd — empty groups/links so DragSorter never mounts.
 * Uses happy-dom client mount so zustand editMode is visible (SSR snapshot is initial).
 * @vitest-environment happy-dom
 */

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Page } from "@beacon/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useUiStore } from "../../hooks/useUiStore";

/** Avoid network from EditModeToggle's useBootstrapQuery. */
vi.mock("../../api/queries", () => ({
  BOOTSTRAP_KEY: ["bootstrap"] as const,
  useBootstrapQuery: () => ({
    data: { authenticated: true, initialized: true },
  }),
}));

/** PageForm mutations when New page / edit panels open — no QueryClient needed. */
vi.mock("../../api/mutations", () => ({
  mutationErrorMessage: (err: unknown) =>
    err instanceof Error ? err.message : String(err),
  useCreatePageMutation: () => ({ isPending: false, mutate: vi.fn() }),
  useUpdatePageMutation: () => ({ isPending: false, mutate: vi.fn() }),
  useDeletePageMutation: () => ({ isPending: false, mutate: vi.fn() }),
  useCreateGroupMutation: () => ({ isPending: false, mutate: vi.fn() }),
  useUpdateGroupMutation: () => ({ isPending: false, mutate: vi.fn() }),
  useDeleteGroupMutation: () => ({ isPending: false, mutate: vi.fn() }),
  useCreateLinkMutation: () => ({ isPending: false, mutate: vi.fn() }),
  useUpdateLinkMutation: () => ({ isPending: false, mutate: vi.fn() }),
  useDeleteLinkMutation: () => ({ isPending: false, mutate: vi.fn() }),
}));

const { EditChrome } = await import("./EditChrome");
const {
  EditModeToggle,
  notifyDialogClose,
  notifyDialogOpen,
} = await import("./EditModeToggle");

const now = 1_700_000_000_000;

const samplePage: Page = {
  id: 1,
  name: "Home",
  slug: "home",
  icon: null,
  position: 1024,
  isPrivate: false,
  createdAt: now,
  updatedAt: now,
};

function chromeProps(overrides: {
  authenticated: boolean;
  activePage?: Page | null;
}) {
  return {
    authenticated: overrides.authenticated,
    activePage:
      overrides.activePage === undefined ? samplePage : overrides.activePage,
    pageGroups: [] as const,
    linksByGroup: new Map<number, never[]>(),
    children: createElement("div", { "data-testid": "page-body" }, "body"),
  };
}

function pressEscape() {
  window.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    }),
  );
}

describe("EditChrome guest / admin toolbar + drag targets", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  async function mount(node: ReactNode) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(node);
    });
    return host;
  }

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;

    useUiStore.setState({
      editMode: false,
      editDragTarget: "links",
      activePageSlug: null,
      selectedEngineId: null,
    });
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    root = null;
    host?.remove();
    host = null;
  });

  it("guest: no toolbar even when editMode is true", async () => {
    useUiStore.setState({ editMode: true });
    const el = await mount(
      createElement(EditChrome, chromeProps({ authenticated: false })),
    );

    expect(el.querySelector('[data-testid="page-body"]')).toBeTruthy();
    expect(el.querySelector(".hp-edit-toolbar")).toBeNull();
    expect(el.querySelector("[data-edit-controls]")).toBeNull();
    expect(el.querySelector("[data-drag-target]")).toBeNull();
    expect(el.textContent).not.toContain("排序链接");
    expect(el.textContent).not.toContain("排序分组");
    expect(el.textContent).not.toContain("排序页面");
  });

  it("admin editMode: toolbar with Sort links/groups/pages buttons", async () => {
    useUiStore.setState({ editMode: true, editDragTarget: "links" });
    const el = await mount(
      <><EditModeToggle authenticated /><EditChrome {...chromeProps({ authenticated: true })} /></>,
    );

    const toolbar = el.querySelector(".hp-edit-toolbar");
    expect(toolbar).toBeTruthy();
    expect(toolbar!.getAttribute("data-edit-controls")).toBe("true");

    const links = el.querySelector(
      'button[data-drag-target="links"]',
    ) as HTMLButtonElement | null;
    const groups = el.querySelector(
      'button[data-drag-target="groups"]',
    ) as HTMLButtonElement | null;
    const pages = el.querySelector(
      'button[data-drag-target="pages"]',
    ) as HTMLButtonElement | null;

    expect(links?.textContent).toBe("排序链接");
    expect(groups?.textContent).toBe("排序分组");
    expect(pages?.textContent).toBe("排序页面");
    expect(links?.getAttribute("aria-pressed")).toBe("true");
    expect(
      el.querySelector('[aria-label="排序对象"]'),
    ).toBeTruthy();
  });

  it("setEditDragTarget via Sort target button click (real zustand)", async () => {
    useUiStore.setState({ editMode: true, editDragTarget: "links" });
    const el = await mount(
      <><EditModeToggle authenticated /><EditChrome {...chromeProps({ authenticated: true })} /></>,
    );

    expect(useUiStore.getState().editDragTarget).toBe("links");

    const groupsBtn = el.querySelector(
      'button[data-drag-target="groups"]',
    ) as HTMLButtonElement;
    await act(async () => {
      groupsBtn.click();
    });
    expect(useUiStore.getState().editDragTarget).toBe("groups");
    expect(groupsBtn.getAttribute("aria-pressed")).toBe("true");

    const pagesBtn = el.querySelector(
      'button[data-drag-target="pages"]',
    ) as HTMLButtonElement;
    await act(async () => {
      pagesBtn.click();
    });
    expect(useUiStore.getState().editDragTarget).toBe("pages");
    expect(pagesBtn.getAttribute("aria-pressed")).toBe("true");

    const linksBtn = el.querySelector(
      'button[data-drag-target="links"]',
    ) as HTMLButtonElement;
    await act(async () => {
      linksBtn.click();
    });
    expect(useUiStore.getState().editDragTarget).toBe("links");
  });

  it("New page panel: Esc closes panel without exiting edit mode (R20.7)", async () => {
    useUiStore.setState({ editMode: true });
    const el = await mount(
      <><EditModeToggle authenticated /><EditChrome {...chromeProps({ authenticated: true })} /></>,
    );

    const newPageBtn = Array.from(el.querySelectorAll("button")).find(
      (b) => b.textContent === "新建页面",
    ) as HTMLButtonElement | undefined;
    expect(newPageBtn).toBeTruthy();

    await act(async () => {
      newPageBtn!.click();
    });

    const panel = el.querySelector(".hp-edit-panel");
    expect(panel).toBeTruthy();
    expect(panel!.getAttribute("role")).toBe("dialog");
    expect(panel!.getAttribute("aria-modal")).toBe("true");
    expect(useUiStore.getState().editMode).toBe(true);

    await act(async () => {
      pressEscape();
    });

    expect(el.querySelector(".hp-edit-panel")).toBeNull();
    expect(useUiStore.getState().editMode).toBe(true);
  });

  it("admin editMode without panel: Esc exits edit mode", async () => {
    useUiStore.setState({ editMode: true });
    await mount(
      <><EditModeToggle authenticated /><EditChrome {...chromeProps({ authenticated: true })} /></>,
    );

    expect(useUiStore.getState().editMode).toBe(true);

    await act(async () => {
      pressEscape();
    });

    expect(useUiStore.getState().editMode).toBe(false);
  });

  it("nested: Esc closes delete confirm only (panel + editMode stay)", async () => {
    useUiStore.setState({ editMode: true });
    const el = await mount(
      <><EditModeToggle authenticated /><EditChrome {...chromeProps({ authenticated: true })} /></>,
    );

    const editPageBtn = Array.from(el.querySelectorAll("button")).find(
      (b) => b.textContent === "编辑页面",
    ) as HTMLButtonElement | undefined;
    expect(editPageBtn).toBeTruthy();

    await act(async () => {
      editPageBtn!.click();
    });

    expect(el.querySelector(".hp-edit-panel")).toBeTruthy();
    expect(el.querySelector('[role="alertdialog"]')).toBeNull();

    const deleteBtn = el.querySelector(
      "button[data-delete-target]",
    ) as HTMLButtonElement | null;
    expect(deleteBtn).toBeTruthy();
    expect(deleteBtn!.getAttribute("data-delete-target")).toBe("Home");

    await act(async () => {
      deleteBtn!.click();
    });

    const confirm = el.querySelector('[role="alertdialog"][aria-modal="true"]');
    expect(confirm).toBeTruthy();
    expect(confirm!.getAttribute("data-confirm-target")).toBe("Home");
    expect(useUiStore.getState().editMode).toBe(true);

    await act(async () => {
      pressEscape();
    });

    // Confirm dismissed; edit panel and edit mode remain (R06 nested Esc).
    expect(el.querySelector('[role="alertdialog"]')).toBeNull();
    expect(el.querySelector(".hp-edit-panel")).toBeTruthy();
    expect(useUiStore.getState().editMode).toBe(true);
  });

  it("dialog depth refcount: two opens need two closes before Esc exits edit", async () => {
    useUiStore.setState({ editMode: true });
    await mount(
      createElement(EditModeToggle, { authenticated: true }),
    );

    expect(useUiStore.getState().editMode).toBe(true);

    await act(async () => {
      notifyDialogOpen();
      notifyDialogOpen();
    });

    await act(async () => {
      pressEscape();
    });
    expect(useUiStore.getState().editMode).toBe(true);

    await act(async () => {
      notifyDialogClose();
    });
    await act(async () => {
      pressEscape();
    });
    // One layer still open — must not exit edit mode.
    expect(useUiStore.getState().editMode).toBe(true);

    await act(async () => {
      notifyDialogClose();
    });
    await act(async () => {
      pressEscape();
    });
    expect(useUiStore.getState().editMode).toBe(false);
  });
});
