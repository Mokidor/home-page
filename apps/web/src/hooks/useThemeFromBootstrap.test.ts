/**
 * useThemeFromBootstrap: settings → #hp-tokens / #hp-preset / #hp-user (G2).
 * @vitest-environment happy-dom
 */

import { createElement, act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { BootstrapResponse } from "@beacon/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HP_SCHEME_ATTR, HP_STYLE_NODE_IDS } from "../theme/contract";
import { apertureCss } from "../theme/presets/apertureCss";
import { ledgerCss } from "../theme/presets/ledgerCss";
import { signalCss } from "../theme/presets/signalCss";
import { apertureTokensFor } from "../theme/tokens";
import { tokensToCss } from "../theme/engine";

/** Mutable bootstrap payload consumed by the mocked query hook. */
const bootstrapState: { data: BootstrapResponse | undefined } = {
  data: undefined,
};

/** Imperative re-render trigger installed by ThemeHost. */
let bumpRender: (() => void) | null = null;

vi.mock("../api/queries", () => ({
  BOOTSTRAP_KEY: ["bootstrap"] as const,
  useBootstrapQuery: () => ({ data: bootstrapState.data }),
}));

// Import after mock so the hook sees the mocked query.
const { useThemeFromBootstrap } = await import("./useThemeFromBootstrap");

function ThemeHost() {
  const [, setTick] = useState(0);
  bumpRender = () => setTick((n) => n + 1);
  useThemeFromBootstrap();
  return null;
}

function makeBootstrap(
  settings: Record<string, unknown> = {},
): BootstrapResponse {
  return {
    pages: [],
    groups: [],
    links: [],
    engines: [],
    settings,
    authenticated: true,
    initialized: true,
  };
}

function mockMatchMedia(matches: boolean) {
  const listeners = new Set<(ev: MediaQueryListEvent) => void>();
  const mql = {
    matches,
    media: "(prefers-color-scheme: dark)",
    onchange: null as ((this: MediaQueryList, ev: MediaQueryListEvent) => void) | null,
    addEventListener: (
      _type: string,
      listener: EventListenerOrEventListenerObject,
    ) => {
      if (typeof listener === "function") {
        listeners.add(listener as (ev: MediaQueryListEvent) => void);
      }
    },
    removeEventListener: (
      _type: string,
      listener: EventListenerOrEventListenerObject,
    ) => {
      if (typeof listener === "function") {
        listeners.delete(listener as (ev: MediaQueryListEvent) => void);
      }
    },
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => true,
    /** Test helper: flip system preference and notify. */
    _setMatches(next: boolean) {
      mql.matches = next;
      const ev = { matches: next } as MediaQueryListEvent;
      for (const l of listeners) l(ev);
    },
  };
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation(() => mql),
  });
  return mql;
}

function styleText(id: string): string {
  return document.getElementById(id)?.textContent ?? "";
}

describe("useThemeFromBootstrap", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  async function mount(
    settings: Record<string, unknown>,
    prefersDark = true,
  ) {
    const mql = mockMatchMedia(prefersDark);
    bootstrapState.data = makeBootstrap(settings);

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(ThemeHost));
    });

    return mql;
  }

  async function updateSettings(settings: Record<string, unknown>) {
    bootstrapState.data = makeBootstrap(settings);
    await act(async () => {
      bumpRender?.();
    });
  }

  beforeEach(() => {
    // React 19 act() requires this flag under vitest + happy-dom.
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;

    bootstrapState.data = undefined;
    bumpRender = null;

    for (const id of Object.values(HP_STYLE_NODE_IDS)) {
      document.getElementById(id)?.remove();
    }
    document.documentElement.removeAttribute(HP_SCHEME_ATTR);
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    root = null;
    host?.remove();
    host = null;
    bootstrapState.data = undefined;
    bumpRender = null;
    for (const id of Object.values(HP_STYLE_NODE_IDS)) {
      document.getElementById(id)?.remove();
    }
    document.documentElement.removeAttribute(HP_SCHEME_ATTR);
  });

  it("creates #hp-tokens, #hp-preset, #hp-user style nodes", async () => {
    await mount({});
    expect(document.getElementById(HP_STYLE_NODE_IDS.tokens)).toBeTruthy();
    expect(document.getElementById(HP_STYLE_NODE_IDS.preset)).toBeTruthy();
    expect(document.getElementById(HP_STYLE_NODE_IDS.user)).toBeTruthy();
  });

  it("preset aperture injects aperture CSS into #hp-preset", async () => {
    await mount({ preset: "aperture", color_scheme: "dark" });
    expect(styleText(HP_STYLE_NODE_IDS.preset)).toBe(apertureCss);
  });

  it("preset signal injects signal CSS into #hp-preset", async () => {
    await mount({ preset: "signal", color_scheme: "dark" });
    expect(styleText(HP_STYLE_NODE_IDS.preset)).toBe(signalCss);
  });

  it("preset ledger injects ledger CSS into #hp-preset", async () => {
    await mount({ preset: "ledger", color_scheme: "dark" });
    expect(styleText(HP_STYLE_NODE_IDS.preset)).toBe(ledgerCss);
  });

  it("invalid preset falls back to aperture", async () => {
    await mount({ preset: "unknown-preset", color_scheme: "dark" });
    expect(styleText(HP_STYLE_NODE_IDS.preset)).toBe(apertureCss);
  });

  it("theme_tokens merge into #hp-tokens over aperture base", async () => {
    await mount({
      color_scheme: "dark",
      theme_tokens: { accent: "#ff00aa", radius: "4px" },
    });
    const tokensCss = styleText(HP_STYLE_NODE_IDS.tokens);
    const expected = tokensToCss({
      ...apertureTokensFor("dark"),
      accent: "#ff00aa",
      radius: "4px",
    });
    expect(tokensCss).toBe(expected);
    expect(tokensCss).toContain("--hp-accent: #ff00aa");
    expect(tokensCss).toContain("--hp-radius: 4px");
    // Un-overridden base token still present
    expect(tokensCss).toContain("--hp-bg: #0a0a0f");
  });

  it("custom_css is written to #hp-user", async () => {
    const custom = ".hp-card { outline: 2px solid red; }";
    await mount({ custom_css: custom, color_scheme: "dark" });
    expect(styleText(HP_STYLE_NODE_IDS.user)).toBe(custom);
  });

  it("missing custom_css yields empty #hp-user", async () => {
    await mount({ color_scheme: "dark" });
    expect(styleText(HP_STYLE_NODE_IDS.user)).toBe("");
  });

  it("color_scheme dark sets data-hp-scheme=dark and dark tokens", async () => {
    await mount({ color_scheme: "dark" }, /* prefersDark */ false);
    expect(document.documentElement.getAttribute(HP_SCHEME_ATTR)).toBe("dark");
    expect(styleText(HP_STYLE_NODE_IDS.tokens)).toBe(
      tokensToCss(apertureTokensFor("dark")),
    );
  });

  it("color_scheme light sets data-hp-scheme=light and light tokens", async () => {
    await mount({ color_scheme: "light" }, /* prefersDark */ true);
    expect(document.documentElement.getAttribute(HP_SCHEME_ATTR)).toBe("light");
    expect(styleText(HP_STYLE_NODE_IDS.tokens)).toBe(
      tokensToCss(apertureTokensFor("light")),
    );
  });

  it("color_scheme auto follows system preference (dark)", async () => {
    await mount({ color_scheme: "auto" }, true);
    expect(document.documentElement.getAttribute(HP_SCHEME_ATTR)).toBe("dark");
    expect(styleText(HP_STYLE_NODE_IDS.tokens)).toContain("--hp-bg: #0a0a0f");
  });

  it("color_scheme auto follows system preference (light)", async () => {
    await mount({ color_scheme: "auto" }, false);
    expect(document.documentElement.getAttribute(HP_SCHEME_ATTR)).toBe("light");
    expect(styleText(HP_STYLE_NODE_IDS.tokens)).toContain("--hp-bg: #f2f2f7");
  });

  it("auto re-applies when system prefers-color-scheme changes", async () => {
    const mql = await mount({ color_scheme: "auto" }, true);
    expect(document.documentElement.getAttribute(HP_SCHEME_ATTR)).toBe("dark");

    await act(async () => {
      mql._setMatches(false);
    });

    expect(document.documentElement.getAttribute(HP_SCHEME_ATTR)).toBe("light");
    expect(styleText(HP_STYLE_NODE_IDS.tokens)).toBe(
      tokensToCss(apertureTokensFor("light")),
    );
  });

  it("fixed color_scheme ignores system preference changes", async () => {
    const mql = await mount({ color_scheme: "dark" }, false);
    expect(document.documentElement.getAttribute(HP_SCHEME_ATTR)).toBe("dark");

    await act(async () => {
      mql._setMatches(true);
    });

    expect(document.documentElement.getAttribute(HP_SCHEME_ATTR)).toBe("dark");
  });

  it("settings updates re-drive all three style nodes", async () => {
    await mount({
      preset: "aperture",
      color_scheme: "dark",
      custom_css: "/* a */",
      theme_tokens: { accent: "#111111" },
    });

    expect(styleText(HP_STYLE_NODE_IDS.preset)).toBe(apertureCss);
    expect(styleText(HP_STYLE_NODE_IDS.user)).toBe("/* a */");
    expect(styleText(HP_STYLE_NODE_IDS.tokens)).toContain("--hp-accent: #111111");

    await updateSettings({
      preset: "signal",
      color_scheme: "light",
      custom_css: "/* b */",
      theme_tokens: { accent: "#222222" },
    });

    expect(styleText(HP_STYLE_NODE_IDS.preset)).toBe(signalCss);
    expect(styleText(HP_STYLE_NODE_IDS.user)).toBe("/* b */");
    expect(styleText(HP_STYLE_NODE_IDS.tokens)).toContain("--hp-accent: #222222");
    expect(document.documentElement.getAttribute(HP_SCHEME_ATTR)).toBe("light");
  });

  it("non-object theme_tokens are ignored (base tokens only)", async () => {
    await mount({
      color_scheme: "dark",
      theme_tokens: "not-an-object",
    });
    expect(styleText(HP_STYLE_NODE_IDS.tokens)).toBe(
      tokensToCss(apertureTokensFor("dark")),
    );
  });

  it("non-string custom_css becomes empty #hp-user", async () => {
    await mount({
      color_scheme: "dark",
      custom_css: 42 as unknown as string,
    });
    expect(styleText(HP_STYLE_NODE_IDS.user)).toBe("");
  });
});
