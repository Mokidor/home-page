import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { ExternalLink } from "lucide-react";

import { useT } from "../../copy";
import { LUCIDE_STROKE_WIDTH } from "../../lib/lucide";
import { CardIcon, siteArt } from "./LinkCard";
import {
  ENTER_DURATION_MS,
  EXIT_DURATION_MS,
  computeFlightVars,
  subscribeShowcaseTilt,
  useCardShowcaseStore,
  type ShowcasePhase,
  type ShowcaseTilt,
} from "./card-showcase-store";

const FLIGHT_ENTER_MS = 760;

function formatHost(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Centered enlarged 360-degree flip showcase portal.
 * Mounted once in PageRoute so switching between cards keeps the spotlight
 * backdrop seamless without flicker and cleans up on navigation or edit mode.
 */
export function CardShowcase() {
  const entry = useCardShowcaseStore((s) => s.entry);
  const inCorridor = useCardShowcaseStore((s) => s.inCorridor);
  const flightRef = useRef<HTMLDivElement | null>(null);
  const spinRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLAnchorElement | null>(null);
  const animsRef = useRef<Animation[]>([]);
  const prevAnimKeyRef = useRef<{ launchKey: number; phase: ShowcasePhase } | null>(null);
  const t = useT();

  const artwork = useMemo(
    () => (entry ? siteArt(entry.link.url) : undefined),
    [entry?.link.url],
  );

  // Separate straight-line flight from centered 360-degree Y-rotation via Web
  // Animations API so the card spins smoothly at an unhurried pace without
  // intermediate keyframe stalls or post-spin X-axis drift, and settles on a
  // crisp flat 2D identity transform (`transform: none`) for sharp Retina rendering.
  useLayoutEffect(() => {
    const cancelActive = () => {
      for (const anim of animsRef.current) {
        try {
          anim.cancel();
        } catch {
          // ignore
        }
      }
      animsRef.current = [];
    };

    if (!entry) {
      cancelActive();
      prevAnimKeyRef.current = null;
      return;
    }

    const prev = prevAnimKeyRef.current;
    prevAnimKeyRef.current = { launchKey: entry.launchKey, phase: entry.phase };

    const flightEl = flightRef.current;
    const spinEl = spinRef.current;
    if (
      !flightEl ||
      !spinEl ||
      typeof flightEl.animate !== "function" ||
      typeof spinEl.animate !== "function"
    ) {
      return;
    }

    if (entry.phase === "open") {
      // If returning from a cancelled close back to open, cancel closing anims.
      if (prev && prev.launchKey === entry.launchKey && prev.phase === "closing") {
        cancelActive();
      }
      return;
    }

    const flight = computeFlightVars(entry.originRect, entry.targetRect);
    const slotTransform = `translate3d(${flight.dx.toFixed(1)}px, ${flight.dy.toFixed(1)}px, 0px) scale3d(${flight.sx.toFixed(4)}, ${flight.sy.toFixed(4)}, 1)`;
    const centerTransform = "translate3d(0px, 0px, 0px) scale3d(1, 1, 1)";

    if (entry.phase === "entering") {
      cancelActive();
      const flightAnim = flightEl.animate(
        [
          { transform: slotTransform, opacity: 0.9 },
          { transform: centerTransform, opacity: 1 },
        ],
        {
          duration: FLIGHT_ENTER_MS,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "none",
        },
      );
      const spinAnim = spinEl.animate(
        [
          { transform: "rotateY(0deg)" },
          { transform: `rotateY(${flight.flipDir * 360}deg)` },
        ],
        {
          duration: ENTER_DURATION_MS,
          easing: "cubic-bezier(0.38, 0, 0.22, 1)",
          fill: "none",
        },
      );
      animsRef.current = [flightAnim, spinAnim];
      return;
    }

    if (entry.phase === "closing") {
      cancelActive();
      const flightAnim = flightEl.animate(
        [
          { transform: centerTransform, opacity: 1 },
          { transform: slotTransform, opacity: 0.12 },
        ],
        {
          duration: EXIT_DURATION_MS,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          fill: "forwards",
        },
      );
      const spinAnim = spinEl.animate(
        [
          { transform: "rotateY(0deg)" },
          { transform: `rotateY(${-flight.flipDir * 360}deg)` },
        ],
        {
          duration: EXIT_DURATION_MS,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          fill: "forwards",
        },
      );
      animsRef.current = [flightAnim, spinAnim];
    }
  }, [entry?.launchKey, entry?.phase]);

  // Direct DOM tilt updates coalesced into one write per animation frame.
  useEffect(() => {
    let rafId: number | null = null;
    let pendingTilt: ShowcaseTilt | null = null;

    const flush = () => {
      rafId = null;
      const el = cardRef.current;
      if (!el) return;
      if (!pendingTilt) {
        delete el.dataset.tilting;
        el.style.removeProperty("--hp-card-mx");
        el.style.removeProperty("--hp-card-my");
        el.style.removeProperty("--hp-showcase-rx");
        el.style.removeProperty("--hp-showcase-ry");
        return;
      }
      el.dataset.tilting = "true";
      el.style.setProperty("--hp-card-mx", `${pendingTilt.mx.toFixed(1)}%`);
      el.style.setProperty("--hp-card-my", `${pendingTilt.my.toFixed(1)}%`);
      el.style.setProperty("--hp-showcase-rx", `${pendingTilt.rx.toFixed(2)}deg`);
      el.style.setProperty("--hp-showcase-ry", `${pendingTilt.ry.toFixed(2)}deg`);
    };

    const unsub = subscribeShowcaseTilt((tilt: ShowcaseTilt | null) => {
      pendingTilt = tilt;
      if (tilt === null) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        flush();
        return;
      }
      if (rafId === null) {
        rafId = requestAnimationFrame(flush);
      }
    });

    return () => {
      unsub();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  // Global dismissal listeners (Escape, scroll, wheel, resize, blur, outside click).
  useEffect(() => {
    if (!entry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        useCardShowcaseStore.getState().dismissByUser();
      }
    };
    const onScroll = () => {
      useCardShowcaseStore.getState().dismissByUser();
    };
    const onResize = () => {
      useCardShowcaseStore.getState().dismissImmediate();
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (cardRef.current && target && cardRef.current.contains(target)) return;
      if (entry.anchorEl && target && entry.anchorEl.contains(target)) return;
      useCardShowcaseStore.getState().dismissByUser();
    };
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (cardRef.current?.contains(target)) return;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.closest('[role="dialog"]')
      ) {
        useCardShowcaseStore.getState().dismissImmediate();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("wheel", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onResize);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("focusin", onFocusIn, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("wheel", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onResize);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("focusin", onFocusIn, true);
    };
  }, [entry]);

  // Track pointer movement while gliding from the grid slot to the centered card.
  useEffect(() => {
    if (!inCorridor) return;
    const onMove = (e: PointerEvent) => {
      useCardShowcaseStore.getState().trackCorridorPointer(e.clientX, e.clientY);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [inCorridor]);

  // Dismiss cleanly when PageRoute unmounts.
  useEffect(() => {
    return () => {
      useCardShowcaseStore.getState().dismissImmediate();
    };
  }, []);

  if (!entry || typeof document === "undefined") {
    return null;
  }

  const flight = computeFlightVars(entry.originRect, entry.targetRect);
  const hostLabel = formatHost(entry.link.url);
  const ordinalStr = String(entry.ordinal).padStart(2, "0");

  const stageStyle: CSSProperties = {
    ...(entry.accent ? { ["--hp-card-accent" as string]: entry.accent } : {}),
    ["--hp-fly-x" as string]: `${flight.dx.toFixed(1)}px`,
    ["--hp-fly-y" as string]: `${flight.dy.toFixed(1)}px`,
    ["--hp-fly-sx" as string]: flight.sx.toFixed(4),
    ["--hp-fly-sy" as string]: flight.sy.toFixed(4),
    ["--hp-flip-dir" as string]: String(flight.flipDir),
    ["--hp-showcase-w" as string]: `${Math.round(entry.targetRect.width)}px`,
    ["--hp-showcase-h" as string]: `${Math.round(entry.targetRect.height)}px`,
  };

  function handleShowcasePointerMove(event: ReactPointerEvent<HTMLAnchorElement>) {
    if (event.pointerType === "touch") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const x = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height));
    useCardShowcaseStore.getState().pointerMoveShowcase({
      mx: 100 * x,
      my: 100 * y,
      rx: 12 * (0.5 - y),
      ry: 15 * (x - 0.5),
    });
  }

  return createPortal(
    <>
      <div
        className="hp-showcase-backdrop"
        data-phase={entry.phase}
        data-rarity={entry.rarity}
        style={
          entry.accent
            ? ({ ["--hp-card-accent" as string]: entry.accent } as CSSProperties)
            : undefined
        }
        aria-hidden="true"
      />
      <div
        className="hp-showcase-stage"
        data-phase={entry.phase}
        data-rarity={entry.rarity}
        data-size={entry.link.size}
        style={stageStyle}
      >
        <div
          ref={flightRef}
          key={entry.launchKey}
          className="hp-showcase-flight"
          data-phase={entry.phase}
        >
          <div
            ref={spinRef}
            className="hp-showcase-spin"
            data-phase={entry.phase}
          >
            <a
              ref={cardRef}
              href={entry.link.url}
              className="hp-showcase-card"
              data-rarity={entry.rarity}
              data-size={entry.link.size}
              data-phase={entry.phase}
              data-link-id={String(entry.link.id)}
              aria-label={entry.link.title}
              onPointerEnter={() => {
                useCardShowcaseStore.getState().pointerEnterShowcase();
              }}
              onPointerMove={handleShowcasePointerMove}
              onPointerLeave={() => {
                useCardShowcaseStore.getState().pointerLeaveShowcase();
              }}
              onClick={() => {
                useCardShowcaseStore.getState().dismissImmediate();
              }}
            >
              {/* Ornate celestial card back visible mid-spin during the 360-degree flip */}
              <span className="hp-showcase-back" aria-hidden="true">
                <span className="hp-showcase-back-frame" />
                <svg
                  className="hp-showcase-crest"
                  viewBox="0 0 120 120"
                  fill="none"
                  aria-hidden="true"
                >
                  <defs>
                    <radialGradient id="hp-crest-glow" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor="currentColor" stopOpacity="0.34" />
                      <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  <circle cx="60" cy="60" r="52" fill="url(#hp-crest-glow)" />
                  <circle cx="60" cy="60" r="46" stroke="currentColor" strokeWidth="0.9" opacity="0.45" />
                  <circle cx="60" cy="60" r="34" stroke="currentColor" strokeWidth="0.8" strokeDasharray="3 5" opacity="0.6" />
                  <circle cx="60" cy="60" r="20" stroke="currentColor" strokeWidth="1" opacity="0.7" />
                  <path
                    d="M60 12 L65 55 L108 60 L65 65 L60 108 L55 65 L12 60 L55 55 Z"
                    fill="currentColor"
                    opacity="0.88"
                  />
                  <circle cx="60" cy="60" r="5" fill="currentColor" />
                </svg>
              </span>

              {/* Enlarged collector front face */}
              <span className="hp-showcase-front">
                <span className="hp-showcase-rarity-frame" aria-hidden="true" />
                <span className="hp-showcase-foil-layer" aria-hidden="true">
                  <span className="hp-showcase-foil" />
                  <span className="hp-showcase-glint" />
                </span>

                <span className="hp-showcase-top">
                  <span className="hp-showcase-top-left">
                    {entry.groupName ? (
                      <span className="hp-showcase-group">{entry.groupName}</span>
                    ) : null}
                  </span>
                  <span className="hp-showcase-top-right" aria-hidden="true">
                    <span className="hp-showcase-ordinal">{ordinalStr}</span>
                    <span className="hp-showcase-star" />
                  </span>
                </span>

                <span className="hp-showcase-icon-stage">
                  <span className="hp-showcase-icon-halo" aria-hidden="true" />
                  <CardIcon
                    key={JSON.stringify([
                      entry.link.iconType,
                      entry.link.iconValue,
                      entry.link.url,
                    ])}
                    link={entry.link}
                    fallback={artwork?.[0]}
                    iconSize={24}
                    faviconSize={256}
                    className="hp-card-icon-wrap hp-showcase-icon"
                  />
                </span>

                <span className="hp-showcase-body">
                  <span className="hp-showcase-title">{entry.link.title}</span>
                  {entry.link.description ? (
                    <span className="hp-showcase-desc">{entry.link.description}</span>
                  ) : null}
                </span>

                <span className="hp-showcase-footer">
                  <span className="hp-showcase-host">{hostLabel}</span>
                  <span className="hp-showcase-open">
                    <span>{t("card.openLink")}</span>
                    <ExternalLink size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
                  </span>
                </span>
              </span>
            </a>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
