/**
 * Lazy inner for GroupSection's edit-mode card grid (task 17.1 / perf).
 *
 * Wraps each card in a dnd-kit SortableItem (drag handle + move controls) and
 * shows the empty-group drop zone. Holds the only link-level @dnd-kit imports,
 * so GroupSection itself stays free of drag code and dnd loads only in edit
 * mode. GroupSection renders this via React.lazy with the plain card grid as the
 * Suspense fallback.
 *
 * Rendered ONLY when GroupSection.editMode is true, which PageRoute sets to
 * `editMode && editDragTarget === "links"` — exactly when EditChrome has already
 * mounted the MultiContainerDragSorter context these SortableItems consume, so
 * there is no context-ordering race.
 *
 * Cards arrive pre-rendered (built once in GroupSection) so LinkCard wiring is
 * never duplicated between the plain and editable paths.
 */

import type { ReactNode } from "react";
import type { Link } from "@beacon/shared";

import { useT } from "../../copy";
import {
  DragHandle,
  GroupDropZone,
  SortableItem,
  SortableMoveControls,
} from "./DragSorter";

export interface EditableCardGridProps {
  groupId: number;
  /** Pre-rendered cards in display order (node already built with editMode). */
  cards: ReadonlyArray<{ link: Link; node: ReactNode }>;
}

export function EditableCardGrid({ groupId, cards }: EditableCardGridProps) {
  const t = useT();

  return (
    <div className="hp-card-grid">
      {cards.length === 0 ? (
        <GroupDropZone groupId={groupId} label={t("drag.dropZone")} />
      ) : null}
      {cards.map(({ link, node }) => (
        <SortableItem
          key={link.id}
          id={link.id}
          data={{ parentId: groupId }}
          className="hp-sortable-card"
        >
          <div className="hp-sortable-card-inner">
            <DragHandle label={t("drag.link", { name: link.title })} />
            <SortableMoveControls id={link.id} itemLabel={link.title} />
            {node}
          </div>
        </SortableItem>
      ))}
    </div>
  );
}

export default EditableCardGrid;
