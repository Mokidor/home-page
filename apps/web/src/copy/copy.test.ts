import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { useUiStore } from "../hooks/useUiStore";
import {
  DEFAULT_LOCALE,
  LOCALES,
  en,
  isLocale,
  t,
  translate,
  useT,
  zhCN,
} from "./index";

afterEach(() => {
  useUiStore.setState({ locale: DEFAULT_LOCALE });
});

describe("copy i18n base (v3 §B1)", () => {
  it("en and zh-CN dictionaries share the exact same keys", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zhCN).sort());
  });

  it("neither dictionary has empty strings", () => {
    for (const dict of [zhCN, en]) {
      for (const [k, v] of Object.entries(dict)) {
        expect(v, `empty value for ${k}`).toBeTruthy();
      }
    }
  });

  it("translate returns locale-specific text", () => {
    expect(translate("zh-CN", "form.cancel")).toBe("取消");
    expect(translate("en", "form.cancel")).toBe("Cancel");
  });

  it("interpolates {param} placeholders per locale", () => {
    expect(translate("en", "card.edit", { title: "Docs" })).toBe("Edit Docs");
    expect(translate("zh-CN", "card.edit", { title: "文档" })).toBe("编辑 文档");
  });

  it("isLocale narrows only supported locales", () => {
    expect(isLocale("zh-CN")).toBe(true);
    expect(isLocale("en")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale(null)).toBe(false);
    expect(isLocale(undefined)).toBe(false);
    expect(LOCALES).toContain(DEFAULT_LOCALE);
  });

  it("t() follows the current store locale; explicit locale overrides it", () => {
    useUiStore.setState({ locale: "zh-CN" });
    expect(t("settings.title")).toBe("设置");

    useUiStore.setState({ locale: "en" });
    expect(t("settings.title")).toBe("Settings");

    expect(t("settings.title", undefined, "zh-CN")).toBe("设置");
  });

  it("useT() routes through the store locale + translate (SSR default)", () => {
    function Probe() {
      const tr = useT();
      return createElement("span", null, tr("edit.toggle.edit"));
    }

    // The node/SSR test env reads the store's initial snapshot (zh-CN); live
    // setState isn't reflected during renderToStaticMarkup (same reason the
    // other SSR tests use prop overrides). Locale switching is covered by the
    // translate() + t() cases above; here we assert useT wires store→translate.
    const html = renderToStaticMarkup(createElement(Probe));
    expect(html).toContain(translate("zh-CN", "edit.toggle.edit"));
    expect(html).toContain("编辑");
  });
});
