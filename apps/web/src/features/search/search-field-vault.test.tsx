/**
 * SearchField hidden-group passphrase interception tests.
 * Verifies that typing the configured passphrase and pressing Enter OR clicking
 * the search submit button clears the input, triggers vault unlock, and NEVER
 * initiates a web search navigation.
 * @vitest-environment happy-dom
 */

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_VAULT_PASSPHRASE,
  vaultPassphraseDigest,
  type Engine,
} from "@beacon/shared";

import { useUiStore } from "../../hooks/useUiStore";
import { useVaultStore } from "../vault/vault-store";

vi.mock("../../api/queries", () => ({
  BOOTSTRAP_KEY: ["bootstrap"] as const,
  useBootstrapQuery: () => ({ data: undefined }),
}));

const { SearchField } = await import("./SearchField");

const engines: Engine[] = [
  {
    id: 1,
    name: "Google",
    urlTemplate: "https://www.google.com/search?q={q}",
    bang: "g",
    suggestKind: null,
    icon: null,
    position: 1024,
    isDefault: true,
  },
];

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("SearchField hidden group passphrase trigger", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  let assignSpy: ReturnType<typeof vi.fn>;
  let openSpy: ReturnType<typeof vi.fn>;
  let unlockSpy: ReturnType<typeof vi.fn>;
  let origUnlock: (passphrase: string) => Promise<boolean>;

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
      selectedEngineId: 1,
    });

    origUnlock = useVaultStore.getState().unlock;
    unlockSpy = vi.fn(async () => true);
    useVaultStore.setState({
      meta: {
        enabled: true,
        digest: vaultPassphraseDigest(DEFAULT_VAULT_PASSPHRASE),
      },
      metaLoaded: true,
      unlocked: false,
      loading: false,
      passphrase: null,
      group: null,
      links: [],
      unlock: unlockSpy as (passphrase: string) => Promise<boolean>,
    });

    assignSpy = vi.fn();
    openSpy = vi.fn();
    vi.spyOn(window, "open").mockImplementation(openSpy as unknown as typeof window.open);
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, assign: assignSpy },
    });
  });

  afterEach(async () => {
    useVaultStore.setState({ unlock: origUnlock });
    vi.restoreAllMocks();
    await act(async () => {
      root?.unmount();
    });
    root = null;
    host?.remove();
    host = null;
  });

  it("intercepts Enter key on passphrase without searching and clears input", async () => {
    const el = await mount(createElement(SearchField, { engines }));
    const input = el.querySelector<HTMLInputElement>(".hp-search-input")!;

    await act(async () => {
      setInputValue(input, DEFAULT_VAULT_PASSPHRASE);
    });
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(unlockSpy).toHaveBeenCalledWith(DEFAULT_VAULT_PASSPHRASE);
    expect(assignSpy).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
    expect(input.value).toBe("");
  });

  it("intercepts clicking the search submit button on passphrase without searching", async () => {
    const el = await mount(createElement(SearchField, { engines }));
    const input = el.querySelector<HTMLInputElement>(".hp-search-input")!;
    const submitBtn = el.querySelector<HTMLButtonElement>(".hp-search-submit")!;

    await act(async () => {
      setInputValue(input, `  ${DEFAULT_VAULT_PASSPHRASE}  `);
    });
    await act(async () => {
      submitBtn.click();
    });

    expect(unlockSpy).toHaveBeenCalledWith(DEFAULT_VAULT_PASSPHRASE);
    expect(assignSpy).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
    expect(input.value).toBe("");
  });

  it("runs normal web search for non-passphrase queries", async () => {
    const el = await mount(createElement(SearchField, { engines }));
    const input = el.querySelector<HTMLInputElement>(".hp-search-input")!;
    const submitBtn = el.querySelector<HTMLButtonElement>(".hp-search-submit")!;

    await act(async () => {
      setInputValue(input, "beacon");
    });
    await act(async () => {
      submitBtn.click();
    });

    expect(unlockSpy).not.toHaveBeenCalled();
    expect(assignSpy).toHaveBeenCalledWith("https://www.google.com/search?q=beacon");
  });

  it("treats passphrase as normal search when vault entry is disabled", async () => {
    useVaultStore.setState({
      meta: { enabled: false, digest: null },
      metaLoaded: true,
    });
    const el = await mount(createElement(SearchField, { engines }));
    const input = el.querySelector<HTMLInputElement>(".hp-search-input")!;

    await act(async () => {
      setInputValue(input, DEFAULT_VAULT_PASSPHRASE);
    });
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(unlockSpy).not.toHaveBeenCalled();
    expect(assignSpy).toHaveBeenCalledWith("https://www.google.com/search?q=888");
  });
});
