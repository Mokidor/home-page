import { describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Engine, Link, Page } from "@beacon/shared";

import { translate } from "../../copy";
import { CommandPalette } from "./CommandPalette";
import { buildPaletteItems, paletteItemTexts } from "./palette-items";

const now = 1_700_000_000_000;

const pages: Page[] = [
  {
    id: 1,
    slug: "home",
    name: "Home",
    icon: null,
    position: 1024,
    isPrivate: false,
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 2,
    slug: "work",
    name: "Work",
    icon: null,
    position: 2048,
    isPrivate: false,
    createdAt: now,
    updatedAt: now,
  },
];

const links: Link[] = [
  {
    id: 11,
    groupId: 1,
    title: "GitHub",
    url: "https://github.com",
    description: "code hosting",
    iconType: "favicon",
    iconValue: null,
    accent: null,
    size: "1x",
    position: 1024,
    createdAt: now,
    updatedAt: now,
  },
];

const engines: Engine[] = [
  {
    id: 21,
    name: "DuckDuckGo",
    urlTemplate: "https://duckduckgo.com/?q={q}",
    bang: "d",
    suggestKind: null,
    icon: null,
    position: 1024,
    isDefault: true,
  },
];

function makeDeps(authenticated: boolean) {
  return {
    t: (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
      translate("zh-CN", key, params),
    authenticated,
    pages,
    links,
    engines,
    variant: "dark" as const,
    nextLocale: "en" as const,
    navigateToPage: vi.fn(),
    toggleTheme: vi.fn(),
    toggleLocale: vi.fn(),
    setPreset: vi.fn(),
    setWallpaperMode: vi.fn(),
    selectEngine: vi.fn(),
    openUrl: vi.fn(),
  };
}

describe("buildPaletteItems (v3 §F)", () => {
  it("admin gets pages + theme + presets + wallpaper + locale + engines + links", () => {
    const deps = makeDeps(true);
    const items = buildPaletteItems(deps);
    const ids = items.map((i) => i.id);

    expect(ids).toContain("page:home");
    expect(ids).toContain("page:work");
    expect(ids).toContain("theme:toggle");
    expect(ids).toContain("preset:aperture");
    expect(ids).toContain("preset:signal");
    expect(ids).toContain("preset:ledger");
    expect(ids).toContain("wallpaper:bing-daily");
    expect(ids).toContain("wallpaper:none");
    expect(ids).toContain("locale:toggle");
    expect(ids).toContain("engine:21");
    expect(ids).toContain("link:11");
  });

  it("guest is gated: no settings-writing commands, keeps locale/engine/pages/links", () => {
    const items = buildPaletteItems(makeDeps(false));
    const ids = items.map((i) => i.id);

    expect(ids).not.toContain("theme:toggle");
    expect(ids).not.toContain("preset:aperture");
    expect(ids).not.toContain("wallpaper:bing-daily");
    expect(ids).toContain("locale:toggle");
    expect(ids).toContain("engine:21");
    expect(ids).toContain("page:home");
    expect(ids).toContain("link:11");
  });

  it("runs wire through to the right callbacks", () => {
    const deps = makeDeps(true);
    const items = buildPaletteItems(deps);
    const byId = new Map(items.map((i) => [i.id, i]));

    byId.get("page:work")!.run();
    expect(deps.navigateToPage).toHaveBeenCalledWith("work");

    byId.get("theme:toggle")!.run();
    expect(deps.toggleTheme).toHaveBeenCalledTimes(1);

    byId.get("preset:signal")!.run();
    expect(deps.setPreset).toHaveBeenCalledWith("signal");

    byId.get("wallpaper:bing-daily")!.run();
    expect(deps.setWallpaperMode).toHaveBeenCalledWith("bing-daily");

    byId.get("engine:21")!.run();
    expect(deps.selectEngine).toHaveBeenCalledWith(21);

    byId.get("link:11")!.run();
    expect(deps.openUrl).toHaveBeenCalledWith("https://github.com");
  });

  it("dark variant labels the toggle as switch-to-light", () => {
    const items = buildPaletteItems(makeDeps(true));
    const toggle = items.find((i) => i.id === "theme:toggle")!;
    expect(toggle.label).toBe(translate("zh-CN", "theme.toLight"));
  });

  it("item texts include keywords for fuzzy matching", () => {
    const items = buildPaletteItems(makeDeps(true));
    const engine = items.find((i) => i.id === "engine:21")!;
    expect(paletteItemTexts(engine)).toContain("DuckDuckGo");
    expect(paletteItemTexts(engine)).toContain("d");
    const link = items.find((i) => i.id === "link:11")!;
    expect(paletteItemTexts(link)).toContain("https://github.com");
  });
});

function wrap(node: ReactNode): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: qc },
      createElement(MemoryRouter, { initialEntries: ["/p/home"] }, node),
    ),
  );
}

describe("CommandPalette SSR", () => {
  it("closed renders nothing", () => {
    const html = wrap(
      createElement(CommandPalette, {
        open: false,
        onClose: () => {},
        pages,
        links,
        engines,
        authenticated: true,
      }),
    );
    expect(html).toBe("");
  });

  it("open renders combobox + items (default zh)", () => {
    const html = wrap(
      createElement(CommandPalette, {
        open: true,
        onClose: () => {},
        pages,
        links,
        engines,
        authenticated: true,
      }),
    );
    expect(html).toContain('data-palette-open="true"');
    expect(html).toContain('role="combobox"');
    expect(html).toContain('role="listbox"');
    expect(html).toContain("Home");
    expect(html).toContain("GitHub");
    // zh placeholder from the dict
    expect(html).toContain("输入命令或搜索链接");
  });

  it("guest palette omits admin commands in the DOM", () => {
    const html = wrap(
      createElement(CommandPalette, {
        open: true,
        onClose: () => {},
        pages,
        links,
        engines,
        authenticated: false,
      }),
    );
    expect(html).not.toContain("hp-palette-item-preset:aperture");
    expect(html).not.toContain("hp-palette-item-theme:toggle");
    expect(html).toContain("hp-palette-item-locale:toggle");
  });
});
