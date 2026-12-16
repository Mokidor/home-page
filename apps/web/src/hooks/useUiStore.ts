import { create } from "zustand";

import type { Locale } from "../copy";

/**
 * Thin UI-only store (design.md §3.5).
 * Server data lives exclusively in TanStack Query (`BOOTSTRAP_KEY`).
 *
 * `editDragTarget` selects which list owns the single DndContext in edit mode
 * (nested dnd-kit contexts are avoided: links vs groups, never both).
 */
export type EditDragTarget = "links" | "groups" | "pages";

export interface UiState {
  editMode: boolean;
  /** Which entity list is currently sortable in edit mode. */
  editDragTarget: EditDragTarget;
  activePageSlug: string | null;
  selectedEngineId: number | null;
  /** Active UI language; hydrated from bootstrap settings.locale (design §B). */
  locale: Locale;
  setEditMode: (v: boolean) => void;
  setEditDragTarget: (t: EditDragTarget) => void;
  setActivePageSlug: (slug: string | null) => void;
  setSelectedEngineId: (id: number | null) => void;
  setLocale: (locale: Locale) => void;
}

export const useUiStore = create<UiState>((set) => ({
  editMode: false,
  editDragTarget: "links",
  activePageSlug: null,
  selectedEngineId: null,
  // Hardcoded default (mirrors copy.DEFAULT_LOCALE) to avoid a runtime import
  // cycle with ../copy, which type-only-imports Locale from here's consumer.
  locale: "zh-CN",
  setEditMode: (v) =>
    set((s) => ({
      editMode: v,
      // Reset to links when entering edit mode for predictable chrome.
      editDragTarget: v ? s.editDragTarget : "links",
    })),
  setEditDragTarget: (t) => set({ editDragTarget: t }),
  setActivePageSlug: (slug) => set({ activePageSlug: slug }),
  setSelectedEngineId: (id) => set({ selectedEngineId: id }),
  setLocale: (locale) => set({ locale }),
}));
