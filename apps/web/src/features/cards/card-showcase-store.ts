import { create } from "zustand";
import type { Link, LinkRarity, LinkSize } from "@beacon/shared";

import { useCardScaleStore } from "../../hooks/useCardScale";

export type ShowcasePhase = "entering" | "open" | "closing";

export interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ShowcasePayload {
  link: Link;
  ordinal: number;
  rarity: LinkRarity;
  groupName?: string;
  accent?: string;
  originRect: RectBox;
  anchorEl: HTMLElement | null;
}

export interface ShowcaseTilt {
  mx: number;
  my: number;
  rx: number;
  ry: number;
}

export interface ShowcaseEntry extends ShowcasePayload {
  /** Monotonic id so each launch plays a fresh 360-degree flip entrance. */
  launchKey: number;
  phase: ShowcasePhase;
  targetRect: RectBox;
  tilt: ShowcaseTilt | null;
}

export interface FlightVars {
  dx: number;
  dy: number;
  sx: number;
  sy: number;
  flipDir: 1 | -1;
}

export const HOVER_INTENT_MS = 140;
export const SWITCH_INTENT_MS = 110;
export const ENTER_DURATION_MS = 1050;
export const EXIT_DURATION_MS = 520;
export const CORRIDOR_GRACE_MS = 450;
export const LEAVE_SLOT_GRACE_MS = 160;
export const LEAVE_SHOWCASE_GRACE_MS = 130;
export const MIN_SHOWCASE_VIEWPORT_WIDTH = 520;

/** Target centered showcase dimensions matching CSS .hp-showcase-card sizing. */
export function computeShowcaseTargetRect(
  size: LinkSize,
  vw: number,
  vh: number,
  cardScale = 1,
): RectBox {
  const factor = Math.min(1.16, Math.max(0.9, cardScale));
  const width =
    size === "2x"
      ? Math.min(vw * 0.86, Math.round(390 * factor))
      : Math.min(vw * 0.82, Math.round(310 * factor));
  const height =
    size === "2x"
      ? Math.min(vh * 0.66, Math.round(324 * factor))
      : Math.min(vh * 0.72, Math.round(396 * factor));
  return {
    left: (vw - width) / 2,
    top: (vh - height) / 2,
    width,
    height,
  };
}

/** FLIP translation, scale ratio, and inward spin direction from slot to center. */
export function computeFlightVars(
  originRect: RectBox,
  targetRect: RectBox,
): FlightVars {
  const originCx = originRect.left + originRect.width / 2;
  const originCy = originRect.top + originRect.height / 2;
  const targetCx = targetRect.left + targetRect.width / 2;
  const targetCy = targetRect.top + targetRect.height / 2;
  const dx = originCx - targetCx;
  const dy = originCy - targetCy;
  const sx =
    targetRect.width > 0
      ? Math.max(0.15, Math.min(1.5, originRect.width / targetRect.width))
      : 0.4;
  const sy =
    targetRect.height > 0
      ? Math.max(0.15, Math.min(1.5, originRect.height / targetRect.height))
      : 0.35;
  const flipDir: 1 | -1 = dx <= 0 ? 1 : -1;
  return { dx, dy, sx, sy, flipDir };
}

export function isPointInRect(
  x: number,
  y: number,
  rect: RectBox,
  padding = 0,
): boolean {
  return (
    x >= rect.left - padding &&
    x <= rect.left + rect.width + padding &&
    y >= rect.top - padding &&
    y <= rect.top + rect.height + padding
  );
}

/** True when moving from (fromX, fromY) to (toX, toY) approaches rect's center. */
export function isMovingTowardRect(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  rect: RectBox,
): boolean {
  if (isPointInRect(toX, toY, rect, 14)) return true;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const prevDist = Math.hypot(cx - fromX, cy - fromY);
  const nextDist = Math.hypot(cx - toX, cy - toY);
  return nextDist < prevDist - 0.5;
}

/** Check whether the current environment allows the desktop hover showcase. */
export function canShowcaseInViewport(): boolean {
  if (typeof window === "undefined") return false;
  if (window.innerWidth > 0 && window.innerWidth < MIN_SHOWCASE_VIEWPORT_WIDTH) {
    return false;
  }
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return false;
  }
  return true;
}

function readViewport(): { vw: number; vh: number } {
  if (typeof window === "undefined") return { vw: 1280, vh: 800 };
  const docEl = typeof document !== "undefined" ? document.documentElement : null;
  return {
    vw: docEl?.clientWidth || window.innerWidth || 1280,
    vh: docEl?.clientHeight || window.innerHeight || 800,
  };
}

function measureRect(el: HTMLElement | null, fallback: RectBox): RectBox {
  if (!el || !el.isConnected) return fallback;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return fallback;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

type TiltListener = (tilt: ShowcaseTilt | null) => void;
const tiltListeners = new Set<TiltListener>();

/** Subscribe to direct 3D tilt updates without triggering React re-renders. */
export function subscribeShowcaseTilt(listener: TiltListener): () => void {
  tiltListeners.add(listener);
  return () => {
    tiltListeners.delete(listener);
  };
}

function emitTilt(tilt: ShowcaseTilt | null) {
  for (const listener of tiltListeners) {
    listener(tilt);
  }
}

interface CardShowcaseState {
  entry: ShowcaseEntry | null;
  pointerInShowcase: boolean;
  inCorridor: boolean;
  scheduleOpen: (payload: ShowcasePayload, pointer?: { x: number; y: number }) => void;
  recordSlotPointer: (
    linkId: number,
    x: number,
    y: number,
    tilt?: ShowcaseTilt,
  ) => void;
  pointerLeaveSlot: (linkId: number, clientX: number, clientY: number) => void;
  pointerEnterShowcase: () => void;
  pointerMoveShowcase: (tilt: ShowcaseTilt) => void;
  pointerLeaveShowcase: () => void;
  trackCorridorPointer: (clientX: number, clientY: number) => void;
  beginClose: () => void;
  dismissByUser: () => void;
  dismissImmediate: () => void;
}

let launchSeq = 0;
let openTimer: ReturnType<typeof setTimeout> | null = null;
let pendingOpenLinkId: number | null = null;
let pendingOpenPayload: ShowcasePayload | null = null;
let hoveredSlot: ShowcasePayload | null = null;
let closeTimer: ReturnType<typeof setTimeout> | null = null;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
let exitTimer: ReturnType<typeof setTimeout> | null = null;
let lastPointer: { x: number; y: number } | null = null;
let dismissedLinkId: number | null = null;

function clearOpenTimer() {
  if (openTimer !== null) {
    clearTimeout(openTimer);
    openTimer = null;
  }
  pendingOpenLinkId = null;
  pendingOpenPayload = null;
}

function clearCloseTimer() {
  if (closeTimer !== null) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
}

function clearSettleTimer() {
  if (settleTimer !== null) {
    clearTimeout(settleTimer);
    settleTimer = null;
  }
}

function clearExitTimer() {
  if (exitTimer !== null) {
    clearTimeout(exitTimer);
    exitTimer = null;
  }
}

function clearAllTimers() {
  clearOpenTimer();
  clearCloseTimer();
  clearSettleTimer();
  clearExitTimer();
}

export const useCardShowcaseStore = create<CardShowcaseState>((set, get) => {
  function openNow(payload: ShowcasePayload) {
    clearAllTimers();
    dismissedLinkId = null;
    const { vw, vh } = readViewport();
    const originRect = measureRect(payload.anchorEl, payload.originRect);
    const targetRect = computeShowcaseTargetRect(
      payload.link.size,
      vw,
      vh,
      useCardScaleStore.getState().cardScale,
    );
    const launchKey = ++launchSeq;
    emitTilt(null);
    set({
      entry: {
        ...payload,
        originRect,
        targetRect,
        launchKey,
        phase: "entering",
        tilt: null,
      },
      pointerInShowcase: false,
      inCorridor: false,
    });
    settleTimer = setTimeout(() => {
      settleTimer = null;
      const cur = get().entry;
      if (cur && cur.launchKey === launchKey && cur.phase === "entering") {
        set({ entry: { ...cur, phase: "open" } });
      }
    }, ENTER_DURATION_MS);
  }

  function scheduleClose(delayMs: number) {
    clearCloseTimer();
    closeTimer = setTimeout(() => {
      closeTimer = null;
      get().beginClose();
    }, delayMs);
  }

  return {
    entry: null,
    pointerInShowcase: false,
    inCorridor: false,

    scheduleOpen(payload, pointer) {
      if (pointer) lastPointer = pointer;
      hoveredSlot = payload;
      if (dismissedLinkId === payload.link.id) return;
      const { entry, pointerInShowcase } = get();

      // Do not resurrect the same card while it is mid-close animation.
      if (entry && entry.link.id === payload.link.id) {
        if (entry.phase === "closing") return;
        clearCloseTimer();
        clearOpenTimer();
        set({ inCorridor: false });
        return;
      }

      // A real pointer event on a different card underneath the z-60 showcase
      // proves the cursor has already left the enlarged card (even if a browser
      // missed pointerleave on the showcase or it was set synthetically).
      if (pointerInShowcase) {
        set({ pointerInShowcase: false, inCorridor: false });
      }

      // Avoid restarting the timer if already queued for this same card, but
      // refresh the payload so measurements stay up to date.
      if (pendingOpenLinkId === payload.link.id && openTimer !== null) {
        pendingOpenPayload = payload;
        return;
      }

      clearOpenTimer();
      pendingOpenLinkId = payload.link.id;
      pendingOpenPayload = payload;
      const delay =
        entry && entry.phase !== "closing" ? SWITCH_INTENT_MS : HOVER_INTENT_MS;
      openTimer = setTimeout(() => {
        const nextPayload = pendingOpenPayload ?? payload;
        openTimer = null;
        pendingOpenLinkId = null;
        pendingOpenPayload = null;
        if (
          get().pointerInShowcase ||
          dismissedLinkId === nextPayload.link.id
        ) {
          return;
        }
        openNow(nextPayload);
      }, delay);
    },

    recordSlotPointer(linkId, x, y, tilt) {
      lastPointer = { x, y };
      const { entry, pointerInShowcase } = get();
      if (
        tilt &&
        entry &&
        entry.link.id === linkId &&
        entry.phase === "open" &&
        !pointerInShowcase
      ) {
        emitTilt(tilt);
      }
    },

    pointerLeaveSlot(linkId, clientX, clientY) {
      if (hoveredSlot?.link.id === linkId) {
        hoveredSlot = null;
      }
      if (dismissedLinkId === linkId) {
        dismissedLinkId = null;
      }
      if (pendingOpenLinkId === linkId) {
        clearOpenTimer();
      }
      const { entry, pointerInShowcase } = get();
      if (!entry || entry.link.id !== linkId || entry.phase === "closing") {
        return;
      }
      if (pointerInShowcase) return;

      // If the showcase card mounted directly over the stationary cursor, treat
      // the pointer as already inside the enlarged card instead of closing it.
      if (isPointInRect(clientX, clientY, entry.targetRect, 8)) {
        clearCloseTimer();
        set({ pointerInShowcase: true, inCorridor: false });
        return;
      }

      const originCenter = {
        x: entry.originRect.left + entry.originRect.width / 2,
        y: entry.originRect.top + entry.originRect.height / 2,
      };
      const prev =
        lastPointer && Math.hypot(clientX - lastPointer.x, clientY - lastPointer.y) >= 4
          ? lastPointer
          : originCenter;
      const headingCenter = isMovingTowardRect(
        prev.x,
        prev.y,
        clientX,
        clientY,
        entry.targetRect,
      );
      lastPointer = { x: clientX, y: clientY };

      if (headingCenter) {
        set({ inCorridor: true });
        scheduleClose(CORRIDOR_GRACE_MS);
      } else {
        set({ inCorridor: false });
        scheduleClose(LEAVE_SLOT_GRACE_MS);
      }
    },

    pointerEnterShowcase() {
      clearCloseTimer();
      clearOpenTimer();
      const { entry } = get();
      if (!entry) return;
      if (entry.phase === "closing") {
        if (dismissedLinkId === entry.link.id) return;
        clearExitTimer();
        set({
          entry: { ...entry, phase: "open" },
          pointerInShowcase: true,
          inCorridor: false,
        });
        return;
      }
      set({ pointerInShowcase: true, inCorridor: false });
    },

    pointerMoveShowcase(tilt) {
      const { entry } = get();
      if (!entry || entry.phase === "closing") return;
      emitTilt(tilt);
    },

    pointerLeaveShowcase() {
      const { entry } = get();
      set({ pointerInShowcase: false, inCorridor: false });
      emitTilt(null);
      if (
        hoveredSlot &&
        (!entry || hoveredSlot.link.id !== entry.link.id) &&
        dismissedLinkId !== hoveredSlot.link.id
      ) {
        get().scheduleOpen(hoveredSlot);
      }
      if (!entry || entry.phase === "closing") return;
      scheduleClose(LEAVE_SHOWCASE_GRACE_MS);
    },

    trackCorridorPointer(clientX, clientY) {
      const { entry, inCorridor, pointerInShowcase } = get();
      if (!entry || !inCorridor || pointerInShowcase || entry.phase === "closing") {
        return;
      }
      if (isPointInRect(clientX, clientY, entry.targetRect, 4)) {
        get().pointerEnterShowcase();
        return;
      }
      const prev = lastPointer ?? { x: clientX, y: clientY };
      if (Math.hypot(clientX - prev.x, clientY - prev.y) < 3) return;
      const stillApproaching = isMovingTowardRect(
        prev.x,
        prev.y,
        clientX,
        clientY,
        entry.targetRect,
      );
      lastPointer = { x: clientX, y: clientY };
      if (!stillApproaching) {
        set({ inCorridor: false });
        scheduleClose(LEAVE_SHOWCASE_GRACE_MS);
      }
    },

    beginClose() {
      clearCloseTimer();
      clearSettleTimer();
      emitTilt(null);
      const { entry } = get();
      if (!entry || entry.phase === "closing") return;
      // Preserve any pending open timer queued for a DIFFERENT hovered card so
      // moving directly from Card 1 to Card 2 automatically launches Card 2.
      if (pendingOpenLinkId === entry.link.id) {
        clearOpenTimer();
      }
      const freshOrigin = measureRect(entry.anchorEl, entry.originRect);
      const launchKey = entry.launchKey;
      set({
        entry: {
          ...entry,
          originRect: freshOrigin,
          phase: "closing",
          tilt: null,
        },
        pointerInShowcase: false,
        inCorridor: false,
      });
      clearExitTimer();
      exitTimer = setTimeout(() => {
        exitTimer = null;
        const cur = get().entry;
        if (cur && cur.launchKey === launchKey && cur.phase === "closing") {
          set({ entry: null, pointerInShowcase: false, inCorridor: false });
          if (
            hoveredSlot &&
            hoveredSlot.link.id !== cur.link.id &&
            hoveredSlot.link.id !== dismissedLinkId &&
            openTimer === null
          ) {
            get().scheduleOpen(hoveredSlot);
          }
        }
      }, EXIT_DURATION_MS);
    },

    dismissByUser() {
      const { entry } = get();
      if (entry) {
        dismissedLinkId = entry.link.id;
      }
      hoveredSlot = null;
      clearOpenTimer();
      get().beginClose();
    },

    dismissImmediate() {
      clearAllTimers();
      emitTilt(null);
      lastPointer = null;
      hoveredSlot = null;
      dismissedLinkId = null;
      if (
        get().entry !== null ||
        get().pointerInShowcase ||
        get().inCorridor
      ) {
        set({ entry: null, pointerInShowcase: false, inCorridor: false });
      }
    },
  };
});
