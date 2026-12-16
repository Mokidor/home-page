/** @vitest-environment happy-dom */

import type { BootstrapResponse, Group, Link } from "@beacon/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiClient } from "../../api/client";
import { BOOTSTRAP_KEY, useBootstrapQuery } from "../../api/queries";
import { useUiStore } from "../../hooks/useUiStore";
import { deriveFaviconSources } from "../../lib/favicon";
import { GroupSection } from "../groups/GroupSection";
import { LinkCard } from "./LinkCard";

const group: Group = {
  id: 7, pageId: 1, name: "Cloud", position: 1024, icon: null,
  collapsed: false, createdAt: 1, updatedAt: 1,
};

const link: Link = {
  id: 1, groupId: group.id, title: "GitHub", url: "https://github.com/",
  description: null, iconType: "favicon", iconValue: null, accent: null,
  size: "1x", position: 1024, createdAt: 1, updatedAt: 1,
};

// Subscribe to the same data as PageRoute so a cache update reaches the props.
function CachedGroup() {
  const { data } = useBootstrapQuery();
  if (!data?.groups[0]) return null;
  return (
    <GroupSection
      group={data.groups[0]}
      links={data.links}
      persistCollapse={data.authenticated}
    />
  );
}

describe("bookmark interactions", () => {
  let host: HTMLDivElement;
  let root: Root;
  let client: QueryClient;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    client = new QueryClient();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useUiStore.setState({ editMode: false });
    client.clear();
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function render(node: ReactNode) {
    await act(async () => {
      root.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
    });
  }

  const icon = () => host.querySelector<HTMLImageElement>(".hp-card-icon-wrap img");

  async function failImage(src: string) {
    const image = icon();
    expect(image?.getAttribute("src")).toBe(src);
    await act(async () => {
      image!.dispatchEvent(new Event("error"));
    });
  }

  it("shows a custom icon and retries a replacement URL on the same card", async () => {
    const custom: Link = { ...link, iconType: "custom", iconValue: "/first.png" };
    await render(<LinkCard link={custom} />);
    await failImage("/first.png");
    expect(icon()).toBeNull();
    await render(<LinkCard link={{ ...custom, iconValue: "/second.png" }} />);
    expect(icon()?.getAttribute("src")).toBe("/second.png");
    await act(async () => {
      icon()!.dispatchEvent(new Event("load"));
    });
    expect(host.querySelector(".hp-card-icon-wrap svg")).toBeNull();
    expect(icon()?.getAttribute("src")).toBe("/second.png");
  });

  it("falls back to bundled GitHub artwork after all sources fail, then retries a changed site", async () => {
    await render(<LinkCard link={link} />);
    for (const src of deriveFaviconSources(link.url)) await failImage(src);
    expect(icon()).toBeNull();
    expect(host.querySelector(".hp-card-icon-wrap svg.lucide-github")).toBeTruthy();

    const url = "https://example.com/";
    await render(<LinkCard link={{ ...link, url }} />);
    expect(icon()?.getAttribute("src")).toBe(deriveFaviconSources(url)[0]);
  });

  function movePointer(card: HTMLElement, pointerType: string) {
    card.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true, clientX: 85, clientY: 55, pointerType,
    }));
  }

  it("tracks the cursor on both axes and releases tilt on cancellation", async () => {
    await render(<LinkCard link={link} />);
    const card = host.querySelector<HTMLAnchorElement>("a.hp-card")!;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 20, 100, 140));
    movePointer(card, "mouse");
    expect(card.dataset.pointer).toBe("in");
    expect(parseFloat(card.style.getPropertyValue("--hp-card-mx"))).toBe(75);
    expect(parseFloat(card.style.getPropertyValue("--hp-card-my"))).toBe(25);
    expect(parseFloat(card.style.getPropertyValue("--hp-card-rx"))).toBeGreaterThan(0);
    expect(parseFloat(card.style.getPropertyValue("--hp-card-ry"))).toBeGreaterThan(0);
    card.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }));
    expect(card.dataset.pointer).toBeUndefined();
    movePointer(card, "touch");
    expect(card.dataset.pointer).toBeUndefined();
  });

  it("does not tilt in edit mode or with reduced motion enabled", async () => {
    const edit = vi.fn();
    await render(<LinkCard link={link} editMode onEdit={edit} />);
    const card = host.querySelector<HTMLAnchorElement>("a.hp-card")!;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 20, 100, 140));
    movePointer(card, "mouse");
    expect(card.dataset.pointer).toBeUndefined();
    host.querySelector<HTMLButtonElement>(".hp-card-edit")!.click();
    expect(edit).toHaveBeenCalledOnce();

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    vi.spyOn(reduced, "matches", "get").mockReturnValue(true);
    vi.spyOn(window, "matchMedia").mockReturnValue(reduced);
    await render(<LinkCard link={link} />);
    const readOnlyCard = host.querySelector<HTMLAnchorElement>("a.hp-card")!;
    vi.spyOn(readOnlyCard, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 20, 100, 140));
    movePointer(readOnlyCard, "mouse");
    expect(readOnlyCard.dataset.pointer).toBeUndefined();
  });

  async function mountGroup(authenticated: boolean) {
    client.setQueryData<BootstrapResponse>(BOOTSTRAP_KEY, {
      pages: [], groups: [group], links: [link], settings: {}, engines: [],
      initialized: true, authenticated,
    });
    await render(<CachedGroup />);
    return host.querySelector<HTMLButtonElement>(".hp-group-collapse")!;
  }

  function cachedCollapse() {
    return client.getQueryData<BootstrapResponse>(BOOTSTRAP_KEY)?.groups[0]?.collapsed;
  }

  // Query observers dispatch their batched updates on the next task.
  async function flushObservers() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it("keeps mobile reorder controls and the edit action separate from card navigation", async () => {
    const { MultiContainerDragSorter } = await import("../edit/DragSorter");
    await import("../edit/EditableCardGrid");
    const mobile = window.matchMedia("(max-width: 768px)");
    vi.spyOn(mobile, "matches", "get").mockReturnValue(true);
    vi.spyOn(window, "matchMedia").mockReturnValue(mobile);
    useUiStore.setState({ editMode: true });
    const onReorder = vi.fn();
    const onEdit = vi.fn();
    const links = [link, { ...link, id: 2, position: 2048, title: "Second" }];
    await render(
      <MultiContainerDragSorter
        kind="links"
        containers={[{ parentId: group.id, items: links }]}
        onReorder={onReorder}
      >
        <GroupSection group={group} links={links} editMode persistCollapse={false} onEditLink={onEdit} />
      </MultiContainerDragSorter>,
    );
    await flushObservers();
    expect(host.querySelectorAll("[data-drag-handle]")).toHaveLength(2);
    expect(host.querySelector(".hp-stagger-item")).toBeNull();
    const first = host.querySelector<HTMLElement>('[data-sortable-id="1"]')!;
    expect(first.querySelector("a")?.getAttribute("href")).toBe(link.url);
    expect(first.querySelector<HTMLButtonElement>('[data-move="up"]')?.disabled).toBe(true);
    await act(async () => first.querySelector<HTMLButtonElement>(".hp-card-edit")!.click());
    expect(onEdit).toHaveBeenCalledWith(link);
    expect(onReorder).not.toHaveBeenCalled();
    await act(async () => first.querySelector<HTMLButtonElement>('[data-move="down"]')!.click());
    expect(onReorder).toHaveBeenCalledWith({
      kind: "links", items: [{ id: 1, position: 2048 }, { id: 2, position: 1024 }],
    });
  });

  it("persists an admin collapse in the bootstrap cache across a remount", async () => {
    const patch = vi.spyOn(apiClient, "patch").mockResolvedValue({ ...group, collapsed: true });
    const toggle = await mountGroup(true);
    await act(async () => toggle.click());
    await flushObservers();
    expect(patch).toHaveBeenCalledWith("/api/groups/7", { collapsed: true });
    expect(cachedCollapse()).toBe(true);
    await render(null);
    await render(<CachedGroup />);
    expect(host.querySelector(".hp-group-collapse")?.getAttribute("aria-expanded")).toBe("false");
  });

  it("restores both the group and cache when the admin update fails", async () => {
    let rejectUpdate!: (error: Error) => void;
    const request = new Promise<Group>((_, reject) => { rejectUpdate = reject; });
    const patch = vi.spyOn(apiClient, "patch").mockReturnValue(request);
    const toggle = await mountGroup(true);
    await act(async () => toggle.click());
    await flushObservers();
    expect(patch).toHaveBeenCalledOnce();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.disabled).toBe(true);
    expect(cachedCollapse()).toBe(true);
    await act(async () => rejectUpdate(new Error("Update failed")));
    await flushObservers();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.disabled).toBe(false);
    expect(cachedCollapse()).toBe(false);
  });

  it("keeps guest toggles local without any write request", async () => {
    const patch = vi.spyOn(apiClient, "patch").mockResolvedValue(group);
    const toggle = await mountGroup(false);
    await act(async () => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(cachedCollapse()).toBe(false);
    await act(async () => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(cachedCollapse()).toBe(false);
    expect(patch).not.toHaveBeenCalled();
  });
});
