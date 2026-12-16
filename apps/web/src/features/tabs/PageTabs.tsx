import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { Page } from "@beacon/shared";
import { Pencil, Plus } from "lucide-react";

import { useBootstrapQuery } from "../../api/queries";
import { useT } from "../../copy";
import {
  useUiStore,
  type EditDragTarget,
} from "../../hooks/useUiStore";
import { LUCIDE_STROKE_WIDTH } from "../../lib/lucide";
import { PageDragList } from "../edit/PageDragList";

export interface PageTabsProps {
  /** Optional override; defaults to bootstrap pages sorted by position. */
  pages?: readonly Page[];
  /**
   * Force authenticated state (tests). Defaults to bootstrap.authenticated.
   */
  authenticated?: boolean;
  /**
   * Force editMode (tests). Defaults to useUiStore.editMode.
   */
  editMode?: boolean;
  /**
   * Force drag target (tests). Defaults to useUiStore.editDragTarget.
   * Page reorder shells mount only when this is `"pages"`.
   */
  editDragTarget?: EditDragTarget;
}

interface UnderlineBox {
  left: number;
  width: number;
}

/** Dispatch create-page for EditChrome panel (beacon:create-page). */
export function requestCreatePage(): void {
  window.dispatchEvent(new CustomEvent("beacon:create-page"));
}

/** Dispatch edit-page with detail.page for EditChrome panel. */
export function requestEditPage(page: Page): void {
  window.dispatchEvent(
    new CustomEvent("beacon:edit-page", { detail: { page } }),
  );
}

/** First grapheme of a page name for the playing-card corner rank index. */
export function tabRankChar(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  return Array.from(trimmed)[0] ?? "";
}

/**
 * One-row text page tabs with sliding underline (Requirements 17.3–17.7).
 * Navigates via React Router to `/p/:slug` without full reload.
 * Edit mode + admin: subtle add/edit controls (R20.2); guest: no extra DOM.
 * When editDragTarget === "pages", tabs become SortableItems (H1 / R21.1).
 */
export function PageTabs({
  pages: pagesProp,
  authenticated: authenticatedProp,
  editMode: editModeProp,
  editDragTarget: editDragTargetProp,
}: PageTabsProps) {
  const { data } = useBootstrapQuery();
  const { slug: routeSlug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const setActivePageSlug = useUiStore((s) => s.setActivePageSlug);
  const storeEditMode = useUiStore((s) => s.editMode);
  const storeDragTarget = useUiStore((s) => s.editDragTarget);
  const t = useT();

  const authenticated =
    authenticatedProp ?? data?.authenticated === true;
  const editMode = editModeProp ?? storeEditMode;
  const editDragTarget = editDragTargetProp ?? storeDragTarget;
  /** Guest / non-edit: zero extra controls in the DOM. */
  const showPageEdit = editMode && authenticated;
  /** Mutually exclusive with group/link DndContext (single owner). */
  const pageSortEnabled =
    showPageEdit && editDragTarget === "pages";

  // Memoize so layout-effect deps stay stable (avoid infinite setUnderline loop).
  const pages = useMemo(() => {
    return (pagesProp ?? data?.pages ?? [])
      .slice()
      .sort((a, b) => a.position - b.position);
  }, [pagesProp, data?.pages]);

  const activeSlug =
    (routeSlug && pages.some((p) => p.slug === routeSlug) ? routeSlug : null) ??
    pages[0]?.slug ??
    null;

  const listRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [underline, setUnderline] = useState<UnderlineBox>({ left: 0, width: 0 });

  const measure = useCallback(() => {
    if (!activeSlug || !listRef.current) return;
    const el = tabRefs.current.get(activeSlug);
    if (!el) return;
    const parent = listRef.current;
    const parentRect = parent.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const left = rect.left - parentRect.left + parent.scrollLeft;
    const width = rect.width;
    // Bail if unchanged — setState with a new object every layout pass loops forever.
    setUnderline((prev) =>
      prev.left === left && prev.width === width ? prev : { left, width },
    );
  }, [activeSlug]);

  // Depend on identity-stable keys, not a fresh array each render.
  const pagesKey = pages.map((p) => `${p.id}:${p.slug}:${p.position}`).join("|");

  useLayoutEffect(() => {
    measure();
  }, [measure, pagesKey, showPageEdit, pageSortEnabled]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  useEffect(() => {
    if (!activeSlug) return;
    // Only write store when slug actually changes (zustand still re-renders subscribers).
    const current = useUiStore.getState().activePageSlug;
    if (current !== activeSlug) {
      setActivePageSlug(activeSlug);
    }
  }, [activeSlug, setActivePageSlug]);

  const onSelect = (slug: string) => {
    if (slug === routeSlug) return;
    setActivePageSlug(slug);
    navigate(`/p/${slug}`);
  };

  // Publish cursor position as CSS vars so the liquid highlight tracks the
  // pointer (interpolated via @property in tabs.css). Client-only; the SSR
  // markup is unaffected.
  const handleTabPointerMove = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      const el = e.currentTarget;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      el.style.setProperty(
        "--hp-tab-mx",
        `${((e.clientX - rect.left) / rect.width) * 100}%`,
      );
      el.style.setProperty(
        "--hp-tab-my",
        `${((e.clientY - rect.top) / rect.height) * 100}%`,
      );
      // Gate the liquid layer on real pointer presence rather than :hover, so
      // touch/pen and the leave-reset below behave identically.
      el.dataset.pointer = "in";
    },
    [],
  );

  /**
   * Reset the liquid highlight when the cursor leaves so the effect fully
   * disappears (and the next entry animates from centre again) instead of
   * freezing wherever the pointer happened to exit.
   */
  const handleTabPointerLeave = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      const el = e.currentTarget;
      delete el.dataset.pointer;
      el.style.removeProperty("--hp-tab-mx");
      el.style.removeProperty("--hp-tab-my");
    },
    [],
  );

  /**
   * Release on touch/pen lift. A finger fires pointermove but usually no
   * pointerleave, so without this a tap would leave the tab stuck lifted.
   */
  const handleTabPointerUp = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === "mouse") return;
      handleTabPointerLeave(e);
    },
    [handleTabPointerLeave],
  );

  const addButton = showPageEdit ? (
    <button
      type="button"
      className="hp-btn hp-btn-icon hp-tab-add"
      aria-label={t("tabs.addPage")}
      data-edit-controls="true"
      data-action="create-page"
      onClick={() => {
        requestCreatePage();
      }}
    >
      <Plus
        size={16}
        strokeWidth={LUCIDE_STROKE_WIDTH}
        aria-hidden="true"
      />
    </button>
  ) : null;

  const underlineEl = (
    <span
      className="hp-tabs-underline"
      aria-hidden="true"
      // Hide sliding underline while page tabs are actively sortable so
      // drag transforms do not fight the 300ms underline animation.
      // Non-page-sort paths keep the full underline animation (H1).
      style={
        pageSortEnabled
          ? { display: "none" }
          : {
              transform: `translateX(${underline.left}px)`,
              width: underline.width,
            }
      }
    />
  );

  const renderTabCluster = (page: Page) => {
    const selected = page.slug === activeSlug;
    return (
      <span
        className="hp-tab-cluster"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 2,
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          role="tab"
          id={`hp-tab-${page.slug}`}
          className="hp-tab"
          aria-selected={selected}
          data-active={selected ? "true" : undefined}
          tabIndex={selected ? 0 : -1}
          ref={(node) => {
            if (node) tabRefs.current.set(page.slug, node);
            else tabRefs.current.delete(page.slug);
          }}
          onClick={() => onSelect(page.slug)}
          onPointerMove={handleTabPointerMove}
          onPointerLeave={handleTabPointerLeave}
          onPointerCancel={handleTabPointerLeave}
          onPointerUp={handleTabPointerUp}
        >
          <span className="hp-tab-index" aria-hidden="true">
            {tabRankChar(page.name)}
          </span>
          <span className="hp-tab-label">{page.name}</span>
        </button>
        {showPageEdit ? (
          <button
            type="button"
            className="hp-btn hp-btn-icon hp-tab-edit"
            aria-label={t("tabs.editPage", { name: page.name })}
            data-edit-controls="true"
            data-action="edit-page"
            data-page-id={String(page.id)}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              requestEditPage(page);
            }}
          >
            <Pencil
              size={16}
              strokeWidth={LUCIDE_STROKE_WIDTH}
              aria-hidden="true"
            />
          </button>
        ) : null}
      </span>
    );
  };

  if (pages.length === 0) {
    return (
      <nav className="hp-tabs" aria-label={t("tabs.ariaLabel")} data-empty="true">
        {showPageEdit ? (
          <div className="hp-tabs-scroller" ref={listRef} role="tablist">
            {addButton}
          </div>
        ) : null}
      </nav>
    );
  }

  const trailing = (
    <>
      {addButton}
      {underlineEl}
    </>
  );

  return (
    <nav
      className="hp-tabs"
      aria-label={t("tabs.ariaLabel")}
      data-page-sort={pageSortEnabled ? "true" : "false"}
    >
      <div className="hp-tabs-scroller" ref={listRef} role="tablist">
        <PageDragList pages={pages} enabled={pageSortEnabled} trailing={trailing}>
          {(page) => renderTabCluster(page)}
        </PageDragList>
      </div>
    </nav>
  );
}
