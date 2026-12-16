import { describe, expect, it } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ThemeToggle } from "./ThemeToggle";

/** SSR render helper (web tests run in node env — no jsdom). */
function render(node: ReactNode): string {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client: qc }, node),
  );
}

describe("ThemeToggle (v3 §D top-bar dark/light)", () => {
  it("guest: renders nothing", () => {
    const html = render(
      createElement(ThemeToggle, { authenticated: false, colorScheme: "dark" }),
    );
    expect(html).toBe("");
  });

  it("admin dark: sun icon + switch-to-light label", () => {
    const html = render(
      createElement(ThemeToggle, {
        authenticated: true,
        colorScheme: "dark",
        systemPrefersDark: false,
      }),
    );
    expect(html).toContain('data-theme-toggle="true"');
    expect(html).toContain('data-variant="dark"');
    expect(html).toContain('aria-label="切换到浅色主题"');
    expect(html).toContain("bs-settings-entry");
    expect(html).toContain("<svg");
  });

  it("admin light: moon icon + switch-to-dark label", () => {
    const html = render(
      createElement(ThemeToggle, {
        authenticated: true,
        colorScheme: "light",
        systemPrefersDark: true,
      }),
    );
    expect(html).toContain('data-variant="light"');
    expect(html).toContain('aria-label="切换到深色主题"');
  });

  it("admin auto: effective variant follows the system preference", () => {
    const darkHtml = render(
      createElement(ThemeToggle, {
        authenticated: true,
        colorScheme: "auto",
        systemPrefersDark: true,
      }),
    );
    expect(darkHtml).toContain('data-variant="dark"');
    expect(darkHtml).toContain('aria-label="切换到浅色主题"');

    const lightHtml = render(
      createElement(ThemeToggle, {
        authenticated: true,
        colorScheme: "auto",
        systemPrefersDark: false,
      }),
    );
    expect(lightHtml).toContain('data-variant="light"');
    expect(lightHtml).toContain('aria-label="切换到深色主题"');
  });
});
