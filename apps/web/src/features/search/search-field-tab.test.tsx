/**
 * Tab-key engine cycling through the real SearchField wiring
 * (Property 46 / R18.3). The `(i + 1) mod L` law itself is covered with
 * fast-check in `engine-storage.test.ts`; this file guards that the keydown
 * handler is actually hooked up to it and that Tab is only hijacked plain.
 * @vitest-environment happy-dom
 */

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Engine } from "@beacon/shared";

import { useUiStore } from "../../hooks/useUiStore";

/** Engines come from props here — keep bootstrap off the network. */
vi.mock("../../api/queries", () => ({
  BOOTSTRAP_KEY: ["bootstrap"] as const,
  useBootstrapQuery: () => ({ data: undefined }),
}));

const { SearchField } = await import("./SearchField");

function makeEngine(id: number, index: number, isDefault = false): Engine {
  return {
    id,
    name: `Engine ${id}`,
    urlTemplate: `https://engine-${id}.test/?q={q}`,
    bang: `e${id}`,
    suggestKind: null,
    icon: null,
    position: (index + 1) * 1024,
    isDefault,
  };
}

const engines: Engine[] = [
  makeEngine(7, 0, true),
  makeEngine(11, 1),
  makeEngine(23, 2),
];

describe("SearchField Tab cycling (R18.3)", () => {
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

  async function pressTab(input: HTMLInputElement, init: KeyboardEventInit = {}) {
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      );
    });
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

  // Feature: beacon-web-mvp, Property 46: 引擎切换循环
  it("unit: each Tab press advances one engine and wraps at the end", async () => {
    // Validates: Requirements 18.3
    useUiStore.setState({ selectedEngineId: engines[0]!.id });
    const el = await mount(createElement(SearchField, { engines }));
    const input = el.querySelector<HTMLInputElement>(".hp-search-input")!;
    expect(input).toBeTruthy();

    const seen: Array<number | null> = [];
    for (let step = 0; step < engines.length + 1; step++) {
      await pressTab(input);
      seen.push(useUiStore.getState().selectedEngineId);
    }

    expect(seen).toEqual([11, 23, 7, 11]);
    // Highlight follows the store selection.
    const active = el.querySelector<HTMLElement>(".hp-engine[data-active]");
    expect(active?.textContent).toBe("Engine 11");
  });

  // Feature: beacon-web-mvp, Property 46: 引擎切换循环
  it("unit: a single engine list stays on that engine", async () => {
    // Validates: Requirements 18.3
    const single = [makeEngine(4, 0, true)];
    useUiStore.setState({ selectedEngineId: 4 });
    const el = await mount(createElement(SearchField, { engines: single }));
    const input = el.querySelector<HTMLInputElement>(".hp-search-input")!;

    await pressTab(input);
    await pressTab(input);

    expect(useUiStore.getState().selectedEngineId).toBe(4);
  });

  it("unit: modified Tab (Ctrl/Meta/Alt) leaves the selection alone", async () => {
    useUiStore.setState({ selectedEngineId: engines[0]!.id });
    const el = await mount(createElement(SearchField, { engines }));
    const input = el.querySelector<HTMLInputElement>(".hp-search-input")!;

    await pressTab(input, { ctrlKey: true });
    await pressTab(input, { metaKey: true });
    await pressTab(input, { altKey: true });

    expect(useUiStore.getState().selectedEngineId).toBe(engines[0]!.id);
  });

  it("unit: empty engine list renders no switcher and Tab is a no-op", async () => {
    const el = await mount(createElement(SearchField, { engines: [] }));
    const input = el.querySelector<HTMLInputElement>(".hp-search-input")!;

    expect(el.querySelector(".hp-engine-switcher")).toBeNull();
    await pressTab(input);
    expect(useUiStore.getState().selectedEngineId).toBeNull();
  });
});
