/**
 * Optional page-level group reorder shell (editMode / R21.1).
 * Renders groups plainly by default; when enabled, lazy-loads the @dnd-kit
 * sorter (GroupDragSorter) so dnd stays off first paint.
 * Ready for PageRoute / EditChrome wiring — not mounted by default.
 */

import { Suspense, lazy, type ReactNode } from "react";
import type { Group, ReorderRequest } from "@beacon/shared";

const GroupDragSorter = lazy(() =>
  import("./GroupDragSorter").then((m) => ({ default: m.GroupDragSorter })),
);

export interface GroupDragListProps {
  /** Active page id — parent for same-page group reorder. */
  pageId: number;
  /** Groups for this page, already sorted by position. */
  groups: readonly Group[];
  /**
   * When true, wrap list in DragSorter + SortableItem shells.
   * When false (view / guest / not editMode), render children only.
   */
  enabled?: boolean;
  /** Disable pointer/keyboard reorder while keeping chrome visible. */
  disabled?: boolean;
  /** Render one group body (e.g. GroupSection) inside the sortable shell. */
  children: (group: Group, index: number) => ReactNode;
  onReorder?: (request: ReorderRequest) => void;
  onErrorMessage?: (message: string) => void;
  className?: string;
}

/**
 * Page-level group list with optional dnd-kit reorder.
 *
 * Usage (later wire):
 * ```tsx
 * <GroupDragList pageId={page.id} groups={pageGroups} enabled={editMode}>
 *   {(group) => <GroupSection group={group} ... />}
 * </GroupDragList>
 * ```
 */
export function GroupDragList({
  pageId,
  groups,
  enabled = false,
  disabled = false,
  children,
  onReorder,
  onErrorMessage,
  className,
}: GroupDragListProps) {
  // Plain group list. Also the Suspense fallback while dnd loads, so the groups
  // stay on screen (no flash to empty) as the chunk arrives.
  const plain = (
    <div className={className} data-group-drag-list="false">
      {groups.map((group, index) => children(group, index))}
    </div>
  );

  if (!enabled || groups.length === 0) {
    return plain;
  }

  return (
    <Suspense fallback={plain}>
      <GroupDragSorter
        pageId={pageId}
        groups={groups}
        disabled={disabled}
        onReorder={onReorder}
        onErrorMessage={onErrorMessage}
        className={className}
      >
        {children}
      </GroupDragSorter>
    </Suspense>
  );
}
