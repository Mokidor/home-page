/** @vitest-environment happy-dom */

import type { Link } from "@beacon/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CARD_SCALE_MAX,
  CARD_SCALE_MIN,
  CARD_SCALE_STORAGE_KEY,
  clampCardScale,
  parseCardScale,
  useCardScaleStore,
} from "../../hooks/useCardScale";
import {
  SHOWCASE_ENABLED_STORAGE_KEY,
  useShowcaseEnabledStore,
} from "../../hooks/useShowcaseEnabled";
import { useUiStore } from "../../hooks/useUiStore";
import {
  CARD_RARITIES,
  resetAutoRarityCache,
  resolveCardRarity,
} from "./card-rarity";
import {
  CORRIDOR_GRACE_MS,
  ENTER_DURATION_MS,
  EXIT_DURATION_MS,
  HOVER_INTENT_MS,
  LEAVE_SHOWCASE_GRACE_MS,
  LEAVE_SLOT_GRACE_MS,
  SWITCH_INTENT_MS,
  computeFlightVars,
  computeShowcaseTargetRect,
  isMovingTowardRect,
  useCardShowcaseStore,
} from "./card-showcase-store";
import { CardShowcase } from "./CardShowcase";
import { CardShowcaseToggle, CardSizeControl } from "./CardSizeControl";
import { LinkCard } from "./LinkCard";

const githubLink: Link = {
  id: 101,
  groupId: 1,
  title: "GitHub",
  url: "https://github.com/",
  description: "Code hosting platform",
  iconType: "favicon",
  iconValue: null,
  accent: null,
  size: "1x",
  rarity: "UR",
  position: 1024,
  createdAt: 1,
  updatedAt: 1,
};

const customRareLink: Link = {
  ...githubLink,
  id: 102,
  title: "Docs",
  url: "https://example.org/docs",
  rarity: "SSR",
};

describe("card border effect resolution", () => {
  beforeEach(() => {
    resetAutoRarityCache();
  });

  it("honors explicit pinned rarity over automatic random matching", () => {
    for (const tier of CARD_RARITIES) {
      expect(resolveCardRarity({ ...githubLink, rarity: tier })).toBe(tier);
    }
  });

  it("auto-assigns balanced random effects across R/SR/SSR/UR and caches per session", () => {
    const picked = [1, 2, 3, 4].map((id) =>
      resolveCardRarity({
        ...githubLink,
        id,
        rarity: null,
        url: `https://site-${id}.example/`,
      }),
    );
    // One full shuffle bag covers all four rich effect tiers once.
    expect([...picked].sort()).toEqual(["R", "SR", "SSR", "UR"]);
    // Repeated reads within the same session stay stable (no hover flicker).
    expect(
      resolveCardRarity({
        ...githubLink,
        id: 1,
        rarity: null,
        url: "https://site-1.example/",
      }),
    ).toBe(picked[0]);
  });
});

describe("showcase geometry & corridor math", () => {
  it("computes inward spin direction and FLIP deltas from origin slot to center", () => {
    const target = computeShowcaseTargetRect("1x", 1280, 800, 1);
    expect(target.width).toBe(310);
    expect(target.height).toBe(396);
    expect(target.left).toBe((1280 - 310) / 2);

    const fromLeft = computeFlightVars(
      { left: 100, top: 560, width: 120, height: 130 },
      target,
    );
    expect(fromLeft.dx).toBeLessThan(0);
    expect(fromLeft.flipDir).toBe(1);
    expect(fromLeft.sx).toBeCloseTo(120 / 310, 3);

    const fromRight = computeFlightVars(
      { left: 1040, top: 560, width: 120, height: 130 },
      target,
    );
    expect(fromRight.dx).toBeGreaterThan(0);
    expect(fromRight.flipDir).toBe(-1);
  });

  it("detects when the pointer approaches vs moves away from the center card", () => {
    const centerRect = { left: 485, top: 202, width: 310, height: 396 };
    expect(isMovingTowardRect(200, 620, 260, 560, centerRect)).toBe(true);
    expect(isMovingTowardRect(200, 620, 140, 680, centerRect)).toBe(false);
    expect(isMovingTowardRect(200, 620, 600, 400, centerRect)).toBe(true);
  });
});

describe("360-flip card showcase & card size interactions", () => {
  let host: HTMLDivElement;
  let root: Root;
  let client: QueryClient;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    resetAutoRarityCache();
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1280,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 800,
    });
    window.localStorage.clear();
    document.documentElement.style.removeProperty("--hp-card-scale");
    useUiStore.setState({ editMode: false });
    useCardScaleStore.setState({ cardScale: 1 });
    useShowcaseEnabledStore.setState({ enabled: true });
    useCardShowcaseStore.getState().dismissImmediate();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    client.setQueryData(["bootstrap"], {
      pages: [],
      groups: [],
      links: [],
      engines: [],
      settings: {},
      authenticated: false,
      initialized: true,
    });
  });

  afterEach(async () => {
    await act(async () => {
      useCardShowcaseStore.getState().dismissImmediate();
      root.unmount();
    });
    useUiStore.setState({ editMode: false });
    useCardScaleStore.setState({ cardScale: 1 });
    useShowcaseEnabledStore.setState({ enabled: true });
    client.clear();
    host.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function render(node: ReactNode) {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>{node}</QueryClientProvider>,
      );
    });
  }

  it("flips hovered card to center enlarged showcase without SR/UR text badges", async () => {
    await render(
      <>
        <LinkCard link={githubLink} ordinal={2} groupName="Cloud" />
        <CardShowcase />
      </>,
    );

    const card = host.querySelector<HTMLAnchorElement>("a.hp-card")!;
    expect(card.dataset.rarity).toBe("UR");
    // Effects only: no SR/UR text badge shown on the card face.
    expect(host.querySelector(".hp-card-rarity-badge")).toBeNull();
    expect(card.textContent).not.toContain("UR");
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(
      new DOMRect(120, 560, 120, 132),
    );

    await act(async () => {
      card.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 180,
          clientY: 620,
          pointerType: "mouse",
        }),
      );
    });

    // Not open yet before hover-intent dwell completes.
    expect(document.body.querySelector(".hp-showcase-card")).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(HOVER_INTENT_MS);
    });

    const showcase = document.body.querySelector<HTMLAnchorElement>(
      ".hp-showcase-card",
    )!;
    expect(showcase).toBeTruthy();
    expect(ENTER_DURATION_MS).toBeGreaterThanOrEqual(900);
    expect(document.body.querySelector(".hp-showcase-flight .hp-showcase-spin")).toBeTruthy();
    expect(
      showcase.querySelector<HTMLImageElement>(".hp-showcase-icon img")?.getAttribute("src"),
    ).toContain("sz=256");
    expect(showcase.dataset.rarity).toBe("UR");
    expect(showcase.dataset.phase).toBe("entering");
    expect(card.dataset.showcased).toBe("true");
    expect(document.body.querySelector(".hp-showcase-back")).toBeTruthy();
    expect(document.body.querySelector(".hp-showcase-back-tier")).toBeNull();
    expect(document.body.querySelector(".hp-showcase-rarity-badge")).toBeNull();
    expect(showcase.textContent).not.toContain("UR");

    await act(async () => {
      vi.advanceTimersByTime(ENTER_DURATION_MS);
    });
    expect(showcase.dataset.phase).toBe("open");

    // Glide from slot toward center: corridor grace keeps showcase alive.
    await act(async () => {
      card.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          clientX: 250,
          clientY: 560,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(CORRIDOR_GRACE_MS - 100);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeTruthy();

    // Enter and move across the centered showcase card -> drives live 3D tilt.
    vi.spyOn(showcase, "getBoundingClientRect").mockReturnValue(
      new DOMRect(485, 202, 310, 396),
    );
    await act(async () => {
      showcase.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 600,
          clientY: 360,
          pointerType: "mouse",
        }),
      );
      showcase.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: 720,
          clientY: 280,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(20);
    });
    expect(
      parseFloat(showcase.style.getPropertyValue("--hp-card-mx")),
    ).toBeGreaterThan(50);
    expect(
      parseFloat(showcase.style.getPropertyValue("--hp-showcase-rx")),
    ).toBeGreaterThan(0);

    // Leaving the enlarged showcase card closes smoothly after grace + exit animation.
    await act(async () => {
      showcase.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          clientX: 20,
          clientY: 20,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(LEAVE_SHOWCASE_GRACE_MS);
    });
    expect(showcase.dataset.phase).toBe("closing");

    await act(async () => {
      vi.advanceTimersByTime(EXIT_DURATION_MS);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeNull();
    expect(card.dataset.showcased).toBeUndefined();
  });

  it("never triggers showcase on touch, editMode, or prefers-reduced-motion", async () => {
    await render(
      <>
        <LinkCard link={customRareLink} />
        <CardShowcase />
      </>,
    );
    const card = host.querySelector<HTMLAnchorElement>("a.hp-card")!;
    expect(card.dataset.rarity).toBe("SSR");
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(
      new DOMRect(120, 560, 120, 132),
    );

    // Touch pointer ignored.
    await act(async () => {
      card.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 160,
          clientY: 600,
          pointerType: "touch",
        }),
      );
      vi.advanceTimersByTime(HOVER_INTENT_MS + 50);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeNull();

    // Edit mode ignored.
    await render(
      <>
        <LinkCard link={customRareLink} editMode />
        <CardShowcase />
      </>,
    );
    await act(async () => {
      card.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 160,
          clientY: 600,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(HOVER_INTENT_MS + 50);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeNull();

    // Reduced motion ignored.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    vi.spyOn(reduced, "matches", "get").mockReturnValue(true);
    vi.spyOn(window, "matchMedia").mockReturnValue(reduced);
    await render(
      <>
        <LinkCard link={customRareLink} />
        <CardShowcase />
      </>,
    );
    await act(async () => {
      card.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 160,
          clientY: 600,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(HOVER_INTENT_MS + 50);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeNull();
  });

  it("clamps card scale and updates --hp-card-scale live from CardSizeControl", async () => {
    expect(clampCardScale(0.2)).toBe(CARD_SCALE_MIN);
    expect(clampCardScale(3.5)).toBe(CARD_SCALE_MAX);
    expect(parseCardScale("1.25")).toBe(1.25);
    expect(parseCardScale("invalid")).toBeNull();

    await render(<CardSizeControl />);
    const trigger = host.querySelector<HTMLButtonElement>(".hp-card-size-trigger")!;
    expect(trigger.textContent).toContain("100%");

    await act(async () => {
      trigger.click();
    });
    const popover = host.querySelector('[data-testid="card-size-popover"]')!;
    expect(popover).toBeTruthy();

    const chips = Array.from(
      popover.querySelectorAll<HTMLButtonElement>(".hp-card-size-chip"),
    );
    // 3rd preset is Large (1.2 => 120%).
    await act(async () => {
      chips[2]!.click();
    });
    expect(useCardScaleStore.getState().cardScale).toBe(1.2);
    expect(document.documentElement.style.getPropertyValue("--hp-card-scale")).toBe("1.2");
    expect(window.localStorage.getItem(CARD_SCALE_STORAGE_KEY)).toBe("1.2");
    expect(trigger.textContent).toContain("120%");
  });

  it("stays closed after Escape even if a synthetic pointerover fires on the same slot", async () => {
    await render(
      <>
        <LinkCard link={customRareLink} />
        <CardShowcase />
      </>,
    );
    const card = host.querySelector<HTMLAnchorElement>("a.hp-card")!;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(
      new DOMRect(120, 560, 120, 132),
    );

    await act(async () => {
      card.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 160,
          clientY: 600,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(HOVER_INTENT_MS + ENTER_DURATION_MS);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeTruthy();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      // Synthetic pointerover while still resting on the same card must not resurrect it.
      card.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 160,
          clientY: 600,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(EXIT_DURATION_MS + HOVER_INTENT_MS);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeNull();

    // Once pointer leaves and re-enters, showcase works again.
    await act(async () => {
      card.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          clientX: 20,
          clientY: 20,
          pointerType: "mouse",
        }),
      );
      card.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 160,
          clientY: 600,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(HOVER_INTENT_MS);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeTruthy();
  });

  it("automatically showcases Card 2 when pointer moves from Card 1 or Showcase 1 to Card 2", async () => {
    await render(
      <>
        <LinkCard link={githubLink} ordinal={0} groupName="Cloud" />
        <LinkCard link={customRareLink} ordinal={1} groupName="Cloud" />
        <CardShowcase />
      </>,
    );
    const cards = Array.from(host.querySelectorAll<HTMLAnchorElement>("a.hp-card"));
    const card1 = cards[0]!;
    const card2 = cards[1]!;
    vi.spyOn(card1, "getBoundingClientRect").mockReturnValue(
      new DOMRect(120, 560, 120, 132),
    );
    vi.spyOn(card2, "getBoundingClientRect").mockReturnValue(
      new DOMRect(260, 560, 120, 132),
    );

    // 1. Open Card 1 showcase.
    await act(async () => {
      card1.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 160,
          clientY: 600,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(HOVER_INTENT_MS + ENTER_DURATION_MS);
    });
    expect(
      document.body.querySelector<HTMLAnchorElement>(".hp-showcase-card")
        ?.dataset.linkId,
    ).toBe(String(githubLink.id));

    // 2. Leave Card 1 away from center (short grace) and enter Card 2 after a
    // realistic gap where Card 1's close timer fires before Card 2's open timer.
    await act(async () => {
      card1.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          clientX: 100,
          clientY: 690,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(LEAVE_SLOT_GRACE_MS - 40);
      card2.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 300,
          clientY: 620,
          pointerType: "mouse",
        }),
      );
      // Advance past Card 1's close trigger and Card 2's open delay.
      vi.advanceTimersByTime(SWITCH_INTENT_MS + HOVER_INTENT_MS + 20);
    });
    const showcase2 = document.body.querySelector<HTMLAnchorElement>(
      ".hp-showcase-card",
    );
    expect(showcase2).toBeTruthy();
    expect(showcase2!.dataset.linkId).toBe(String(customRareLink.id));
    expect(card2.dataset.showcased).toBe("true");
    expect(card1.dataset.showcased).toBeUndefined();

    // 3. Move pointer onto Showcase 2, then leave directly back onto Card 1.
    await act(async () => {
      vi.advanceTimersByTime(ENTER_DURATION_MS);
      showcase2!.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 640,
          clientY: 400,
          pointerType: "mouse",
        }),
      );
      showcase2!.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          clientX: 180,
          clientY: 620,
          pointerType: "mouse",
        }),
      );
      card1.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 180,
          clientY: 620,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(SWITCH_INTENT_MS + HOVER_INTENT_MS + 20);
    });
    const showcase1Again = document.body.querySelector<HTMLAnchorElement>(
      ".hp-showcase-card",
    );
    expect(showcase1Again).toBeTruthy();
    expect(showcase1Again!.dataset.linkId).toBe(String(githubLink.id));
  });

  it("toggles hover showcase on/off via CardShowcaseToggle and dismisses active showcase when disabled", async () => {
    await render(
      <>
        <LinkCard link={githubLink} ordinal={0} groupName="Cloud" />
        <CardShowcase />
        <CardShowcaseToggle />
      </>,
    );
    const card = host.querySelector<HTMLAnchorElement>("a.hp-card")!;
    const toggle = host.querySelector<HTMLButtonElement>(".hp-showcase-toggle")!;
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(
      new DOMRect(120, 560, 120, 132),
    );

    expect(toggle.getAttribute("aria-checked")).toBe("true");

    // Hover opens showcase while enabled.
    await act(async () => {
      card.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 160,
          clientY: 600,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(HOVER_INTENT_MS);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeTruthy();

    // Turning toggle OFF immediately dismisses the showcase and persists "0".
    await act(async () => {
      toggle.click();
    });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(window.localStorage.getItem(SHOWCASE_ENABLED_STORAGE_KEY)).toBe("0");
    expect(document.body.querySelector(".hp-showcase-card")).toBeNull();

    // Hovering again while disabled does not launch the showcase.
    await act(async () => {
      card.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          clientX: 20,
          clientY: 20,
          pointerType: "mouse",
        }),
      );
      card.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 160,
          clientY: 600,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(HOVER_INTENT_MS + 100);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeNull();

    // Turning toggle ON restores hover showcase launch.
    await act(async () => {
      toggle.click();
    });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(window.localStorage.getItem(SHOWCASE_ENABLED_STORAGE_KEY)).toBe("1");

    await act(async () => {
      card.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          clientX: 20,
          clientY: 20,
          pointerType: "mouse",
        }),
      );
      card.dispatchEvent(
        new PointerEvent("pointerover", {
          bubbles: true,
          clientX: 160,
          clientY: 600,
          pointerType: "mouse",
        }),
      );
      vi.advanceTimersByTime(HOVER_INTENT_MS);
    });
    expect(document.body.querySelector(".hp-showcase-card")).toBeTruthy();
  });
});
