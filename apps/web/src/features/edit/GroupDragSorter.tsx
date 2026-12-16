/**
 * Lazy inner for GroupDragList's reorder branch (task 17.1 / perf).
 *
 * Holds the @dnd-kit-backed group reorder markup so it loads only when an admin
 * enters group-reorder mode. GroupDragList renders this via React.lazy with its
 * plain group list as the Suspense fallback, so output is identical until the
 * dnd chunk lands. Extracted verbatim from GroupDragList's former enabled
 * branch — same DOM, same DragSorter wiring.
 */

import { useMemo, type ReactNode } from "react";
import type { Group, ReorderRequest } from "@beacon/shared";

import {
  DragHandle,
  DragSorter,
  SortableItem,
  SortableMoveControls,
} from "./DragSorter";
import type { PositionedItem } from "./drag-logic";

export interface GroupDragSorterProps {
  pageId: number;
  groups: readonly Group[];
  disabled?: boolean;
  children: (group: Group, index: number) => ReactNode;
  onReorder?: (request: ReorderRequest) => void;
  onErrorMessage?: (message: string) => void;
  className?: string;
}

export function GroupDragSorter({
  pageId,
  groups,
  disabled = false,
  children,
  onReorder,
  onErrorMessage,
  className,
}: GroupDragSorterProps) {
  const items: PositionedItem[] = useMemo(
    () =>
      groups.map((g) => ({
        id: g.id,
        position: g.position,
        parentId: pageId,
      })),
    [groups, pageId],
  );

  return (
    <div className={className} data-group-drag-list="true">
      <DragSorter
        kind="groups"
        items={items}
        parentId={pageId}
        strategy="grid"
        disabled={disabled}
        onReorder={onReorder}
        onErrorMessage={onErrorMessage}
      >
        {groups.map((group, index) => (
          <SortableItem
            key={group.id}
            id={group.id}
            data={{ parentId: pageId }}
            className="hp-sortable-group"
          >
            <div className="hp-sortable-group-inner">
              <div
                className="hp-sortable-group-chrome"
                data-edit-controls="true"
              >
                <DragHandle label={`Drag group ${group.name}`} />
                <SortableMoveControls id={group.id} itemLabel={group.name} />
              </div>
              {children(group, index)}
            </div>
          </SortableItem>
        ))}
      </DragSorter>
    </div>
  );
}

export default GroupDragSorter;
