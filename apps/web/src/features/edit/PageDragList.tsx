/**
 * Optional tab-row page reorder shell (editMode / R21.1).
 * Renders plain tabs by default; when enabled, lazy-loads the @dnd-kit sorter
 * (PageDragSorter) so dnd stays off first paint. Wired from PageTabs when
 * editDragTarget === "pages" (single DndContext).
 */

import { Fragment, Suspense, lazy, type ReactNode } from "react";
import type { Page, ReorderRequest } from "@beacon/shared";

const PageDragSorter = lazy(() =>
  import("./PageDragSorter").then((m) => ({ default: m.PageDragSorter })),
);

export interface PageDragListProps {
  /** Pages already sorted by position. */
  pages: readonly Page[];
  /**
   * When true, wrap list in DragSorter + SortableItem shells.
   * When false (view / guest / not page-sort target), render children only.
   */
  enabled?: boolean;
  /** Disable pointer/keyboard reorder while keeping chrome visible. */
  disabled?: boolean;
  /** Render one tab body (e.g. tab cluster) inside the sortable shell. */
  children: (page: Page, index: number) => ReactNode;
  /**
   * Non-sortable siblings after items (add button, underline).
   * Rendered inside DragSorter so layout stays a single flex row.
   */
  trailing?: ReactNode;
  onReorder?: (request: ReorderRequest) => void;
  onErrorMessage?: (message: string) => void;
  className?: string;
}

/**
 * Horizontal page tab list with optional dnd-kit reorder.
 *
 * Usage (PageTabs):
 * ```tsx
 * <PageDragList pages={pages} enabled={pageSortEnabled} trailing={...}>
 *   {(page) => <span className="hp-tab-cluster">...</span>}
 * </PageDragList>
 * ```
 */
export function PageDragList({
  pages,
  enabled = false,
  disabled = false,
  children,
  trailing,
  onReorder,
  onErrorMessage,
  className,
}: PageDragListProps) {
  // Plain, non-sortable tab row. Used both when reorder is off AND as the
  // Suspense fallback while the dnd chunk loads, so nothing shifts on enable.
  const plain = (
    <>
      {pages.map((page, index) => (
        <Fragment key={page.id}>{children(page, index)}</Fragment>
      ))}
      {trailing}
    </>
  );

  if (!enabled || pages.length === 0) {
    return plain;
  }

  return (
    <Suspense fallback={plain}>
      <PageDragSorter
        pages={pages}
        disabled={disabled}
        trailing={trailing}
        onReorder={onReorder}
        onErrorMessage={onErrorMessage}
        className={className}
      >
        {children}
      </PageDragSorter>
    </Suspense>
  );
}
