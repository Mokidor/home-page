/**
 * Lazy inner for PageDragList's reorder branch (task 17.1 / perf).
 *
 * All of @dnd-kit lives behind this file so it is downloaded only when an admin
 * actually enters page-reorder mode, not on every first paint. PageDragList
 * renders this via React.lazy with its plain (non-sortable) tab row as the
 * Suspense fallback, so the visible output is identical until the chunk lands.
 *
 * Extracted verbatim from PageDragList's former enabled branch — same DOM,
 * same DragSorter wiring — so behaviour and the page-tabs tests are unchanged.
 */

import { useMemo, type ReactNode } from "react";
import type { Page, ReorderRequest } from "@beacon/shared";

import {
  DragHandle,
  DragSorter,
  SortableItem,
  SortableMoveControls,
} from "./DragSorter";
import type { PositionedItem } from "./drag-logic";

export interface PageDragSorterProps {
  pages: readonly Page[];
  disabled?: boolean;
  children: (page: Page, index: number) => ReactNode;
  trailing?: ReactNode;
  onReorder?: (request: ReorderRequest) => void;
  onErrorMessage?: (message: string) => void;
  className?: string;
}

export function PageDragSorter({
  pages,
  disabled = false,
  children,
  trailing,
  onReorder,
  onErrorMessage,
  className,
}: PageDragSorterProps) {
  const items: PositionedItem[] = useMemo(
    () => pages.map((p) => ({ id: p.id, position: p.position })),
    [pages],
  );

  return (
    <div className={className} data-page-drag-list="true" style={{ display: "contents" }}>
      <DragSorter
        kind="pages"
        items={items}
        strategy="horizontal"
        disabled={disabled}
        onReorder={onReorder}
        onErrorMessage={onErrorMessage}
      >
        {pages.map((page, index) => (
          <SortableItem
            key={page.id}
            id={page.id}
            className="hp-sortable-page"
            style={{ flexShrink: 0, display: "flex", alignItems: "center" }}
          >
            <div
              className="hp-sortable-page-inner"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 2,
                flexShrink: 0,
              }}
            >
              <div
                className="hp-sortable-page-chrome"
                data-edit-controls="true"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 2,
                  flexShrink: 0,
                }}
              >
                <DragHandle label={`Drag page ${page.name}`} />
                <SortableMoveControls id={page.id} itemLabel={page.name} />
              </div>
              {children(page, index)}
            </div>
          </SortableItem>
        ))}
        {trailing}
      </DragSorter>
    </div>
  );
}

export default PageDragSorter;
