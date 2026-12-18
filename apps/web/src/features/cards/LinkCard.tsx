import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Link, LinkSize } from "@beacon/shared";
import {
  Bookmark,
  Cloud,
  Container,
  ExternalLink,
  FileText,
  Github,
  Globe,
  HardDrive,
  Link as LinkIcon,
  Mail,
  NotebookText,
  Pencil,
  Star,
  Triangle,
  Youtube,
  type LucideIcon,
} from "lucide-react";

import { deriveFaviconSources } from "../../lib/favicon";
import { LUCIDE_STROKE_WIDTH } from "../../lib/lucide";
import { useT } from "../../copy";
import { isShowcaseEnabled } from "../../hooks/useShowcaseEnabled";
import { HP_CLASS } from "../../theme/contract";
import { RARITY_ACCENT, resolveCardRarity } from "./card-rarity";
import {
  canShowcaseInViewport,
  useCardShowcaseStore,
  type ShowcaseTilt,
} from "./card-showcase-store";

export interface LinkCardProps {
  link: Link;
  /** 0-based index among visible cards for stagger entrance (capped in CSS). */
  staggerIndex?: number;
  /** Display order within the current group, independent of the animation cap. */
  ordinal?: number;
  /** Optional parent group name shown in the enlarged center showcase. */
  groupName?: string;
  /** Admin edit mode: show edit affordance. */
  editMode?: boolean;
  onEdit?: () => void;
}

/** Grid column span for a link size (Property 50 / R19.2). */
export function cardColumnSpan(size: LinkSize): 1 | 2 {
  return size === "2x" ? 2 : 1;
}

/** Inline style map for optional accent (Property 39 / R13.7). */
export function accentStyle(accent: string | null | undefined): CSSProperties {
  if (accent == null || accent === "") return {};
  return { ["--hp-card-accent" as string]: accent };
}

/** First visible character of title for favicon fallback (R13.6). */
export function titleInitial(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return "?";
  const chars = Array.from(trimmed);
  return chars[0] ?? "?";
}

/**
 * Small Lucide allow-list (avoid `import *` bundle blow-up), keyed by
 * kebab-case name. A Map (not an object literal) so names coming from the
 * database can never reach `Object.prototype` members.
 * Default sites can also use these components while their favicons load.
 */
const LUCIDE_BY_NAME: ReadonlyMap<string, LucideIcon> = new Map([
  ["bookmark", Bookmark],
  ["cloud", Cloud],
  ["container", Container],
  ["external-link", ExternalLink],
  ["file-text", FileText],
  ["github", Github],
  ["globe", Globe],
  ["hard-drive", HardDrive],
  ["link", LinkIcon],
  ["mail", Mail],
  ["notebook-text", NotebookText],
  ["star", Star],
  ["triangle", Triangle],
  ["youtube", Youtube],
]);

/** Normalize a stored icon name: `HardDrive`, `hard_drive` -> `hard-drive`. */
export function lucideIconKey(name: string): string {
  return name
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[\s_]+/g, "-")
    .toLowerCase();
}

/** Allow-listed icon component, or null so the caller falls back (R13.6). */
export function resolveLucideIcon(name: string | null): LucideIcon | null {
  if (!name) return null;
  return LUCIDE_BY_NAME.get(lucideIconKey(name)) ?? null;
}

/** Local artwork stays visible while a remote favicon is loading or unavailable. */
const SITE_ART = new Map<string, [LucideIcon, string]>([
  ["dash.cloudflare.com", [Cloud, "#ff923b"]],
  ["cloudflare.com", [Cloud, "#ff923b"]],
  ["github.com", [Github, "#b1a2ff"]],
  ["vercel.com", [Triangle, "#b8dbff"]],
  ["hub.docker.com", [Container, "#48baff"]],
  ["mail.google.com", [Mail, "#ff8175"]],
  ["drive.google.com", [HardDrive, "#54d9ac"]],
  ["youtube.com", [Youtube, "#ff5670"]],
  ["notion.so", [NotebookText, "#e0d3ff"]],
]);

export function siteArt(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return SITE_ART.get(host);
  } catch {
    return undefined;
  }
}

function imageSources(link: Link, faviconSize?: number): string[] {
  if (link.iconType === "custom" && link.iconValue) return [link.iconValue];
  if (link.iconType !== "favicon") return [];
  try {
    return deriveFaviconSources(link.url, faviconSize);
  } catch {
    return [];
  }
}

/** Keyed by image identity in LinkCard so editing a failed URL retries immediately. */
export function CardIcon({
  link,
  fallback,
  iconSize = 20,
  faviconSize,
  className,
}: {
  link: Link;
  fallback?: LucideIcon;
  iconSize?: number;
  faviconSize?: number;
  className?: string;
}) {
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const sources = useMemo(
    () => imageSources(link, faviconSize),
    [link.iconType, link.iconValue, link.url, faviconSize],
  );
  const src = sources[index];
  const Icon = link.iconType === "lucide" ? resolveLucideIcon(link.iconValue) : fallback;
  const imgDim = faviconSize && faviconSize >= 128 ? 128 : iconSize >= 32 ? 64 : 32;

  return (
    <span
      className={className ?? `${HP_CLASS.cardIcon} hp-card-icon-wrap`}
      aria-hidden="true"
      data-loaded={loaded}
    >
      {!loaded && (Icon ? (
        <Icon size={iconSize} strokeWidth={LUCIDE_STROKE_WIDTH} />
      ) : (
        <span className="hp-card-icon-fallback" data-placeholder="true">
          {titleInitial(link.title)}
        </span>
      ))}
      {src && (
        <img
          key={src}
          className="hp-card-icon-img"
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          width={imgDim}
          height={imgDim}
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false);
            setIndex((previous) => previous + 1);
          }}
        />
      )}
    </span>
  );
}

// Measure the stationary anchor. Tilting the hit target itself creates a feedback
// loop as the pointer approaches an edge, especially on narrow cards.
function tilt(event: ReactPointerEvent<HTMLAnchorElement>): ShowcaseTilt | null {
  if (event.pointerType === "touch") return null;
  const card = event.currentTarget;
  if (!card.dataset.pointer && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return null;
  }
  const bounds = card.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return null;
  const x = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
  const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height));
  const mx = 100 * x;
  const my = 100 * y;
  const rx = 16 * (0.5 - y);
  const ry = 20 * (x - 0.5);
  card.style.setProperty("--hp-card-mx", `${mx.toFixed(1)}%`);
  card.style.setProperty("--hp-card-my", `${my.toFixed(1)}%`);
  card.style.setProperty("--hp-card-rx", `${rx.toFixed(2)}deg`);
  card.style.setProperty("--hp-card-ry", `${ry.toFixed(2)}deg`);
  card.dataset.pointer = "in";
  return { mx, my, rx: rx * 0.65, ry: ry * 0.65 };
}

function release(event: ReactPointerEvent<HTMLAnchorElement>) {
  delete event.currentTarget.dataset.pointer;
}

export function LinkCard({
  link,
  staggerIndex,
  ordinal,
  groupName,
  editMode = false,
  onEdit,
}: LinkCardProps) {
  const t = useT();
  const artwork = useMemo(() => siteArt(link.url), [link.url]);
  const rarity = useMemo(() => resolveCardRarity(link), [link]);
  const resolvedAccent = link.accent || artwork?.[1] || RARITY_ACCENT[rarity];
  const showcased = useCardShowcaseStore(
    (s) =>
      s.entry !== null &&
      s.entry.link.id === link.id &&
      s.entry.phase !== "closing",
  );

  // Cancel any pending hover-intent timer if this card unmounts or enters edit mode.
  useEffect(() => {
    if (editMode) {
      useCardShowcaseStore.getState().pointerLeaveSlot(link.id, -9999, -9999);
    }
    return () => {
      useCardShowcaseStore.getState().pointerLeaveSlot(link.id, -9999, -9999);
    };
  }, [editMode, link.id]);

  const style: CSSProperties = {
    ...accentStyle(resolvedAccent),
    gridColumn: `span ${cardColumnSpan(link.size)}`,
    ...(staggerIndex != null ? { "--stagger-index": staggerIndex } : {}),
  };
  const cardNumber = ordinal ?? (staggerIndex ?? 0) + 1;

  function triggerShowcase(event: ReactPointerEvent<HTMLAnchorElement>) {
    if (editMode || event.pointerType === "touch") return;
    if (!isShowcaseEnabled() || !canShowcaseInViewport()) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    useCardShowcaseStore.getState().scheduleOpen(
      {
        link,
        ordinal: cardNumber,
        rarity,
        groupName,
        accent: resolvedAccent,
        originRect: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        },
        anchorEl: event.currentTarget,
      },
      { x: event.clientX, y: event.clientY },
    );
  }

  return (
    <div
      className="hp-card-shell"
      data-link-id={String(link.id)}
      data-size={link.size}
      data-rarity={rarity}
    >
      {editMode && onEdit && (
        <button
          type="button"
          className="hp-btn hp-btn-icon hp-card-edit"
          aria-label={t("card.edit", { title: link.title })}
          data-edit-controls="true"
          onClick={(event) => {
            event.stopPropagation();
            onEdit();
          }}
        >
          <Pencil size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
        </button>
      )}
      <a
        href={link.url}
        className={`${HP_CLASS.card}${staggerIndex != null && !editMode ? " hp-stagger-item" : ""}`}
        data-size={link.size}
        data-rarity={rarity}
        data-editing={editMode}
        data-showcased={showcased ? "true" : undefined}
        data-link-id={String(link.id)}
        style={style}
        title={link.description ? `${link.title} · ${link.description}` : link.title}
        onPointerEnter={
          editMode
            ? undefined
            : (event) => {
                tilt(event);
                triggerShowcase(event);
              }
        }
        onPointerMove={
          editMode
            ? undefined
            : (event) => {
                const nextTilt = tilt(event);
                const state = useCardShowcaseStore.getState();
                if (nextTilt) {
                  state.recordSlotPointer(link.id, event.clientX, event.clientY, nextTilt);
                }
                if (
                  !state.pointerInShowcase &&
                  (!state.entry ||
                    (state.entry.link.id !== link.id && state.entry.phase !== "entering"))
                ) {
                  triggerShowcase(event);
                }
              }
        }
        onPointerLeave={(event) => {
          release(event);
          useCardShowcaseStore
            .getState()
            .pointerLeaveSlot(link.id, event.clientX, event.clientY);
        }}
        onPointerCancel={(event) => {
          release(event);
          useCardShowcaseStore
            .getState()
            .pointerLeaveSlot(link.id, -9999, -9999);
        }}
        onPointerUp={(event) => {
          if (event.pointerType !== "mouse") release(event);
        }}
      >
        <span className="hp-card-face">
          <span className="hp-card-rarity-frame" aria-hidden="true" />
          <span className="hp-card-foil" aria-hidden="true" />
          <span className="hp-card-index" aria-hidden="true">
            {String(cardNumber).padStart(2, "0")}
          </span>
          <CardIcon
            key={JSON.stringify([link.iconType, link.iconValue, link.url])}
            link={link}
            fallback={artwork?.[0]}
          />
          <span className="hp-card-text">
            <span className={HP_CLASS.cardTitle}>{link.title}</span>
            <span className={HP_CLASS.cardDescription}>{link.description}</span>
          </span>
        </span>
      </a>
    </div>
  );
}
