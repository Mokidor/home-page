/**
 * Edit mode public surface for route wiring (task 13 / G1).
 * Prefer dynamic import of DragSorter when editMode becomes true.
 */

export { ConfirmDialog } from "./ConfirmDialog";
export { EditModeToggle, notifyDialogClose, notifyDialogOpen } from "./EditModeToggle";
export { PageForm } from "./PageForm";
export { GroupForm } from "./GroupForm";
export { LinkForm } from "./LinkForm";
export {
  deleteConfirmMessage,
  fieldErrorsFromZod,
  shouldExitEditModeOnEsc,
  validateWithSchema,
} from "./form-utils";

export {
  EditChrome,
  requestCreateGroup,
  requestCreateLink,
  requestEditGroup,
  requestEditLink,
} from "./EditChrome";

export type { EditChromeProps, EditPanel } from "./EditChrome";

export { GroupDragList } from "./GroupDragList";
export type { GroupDragListProps } from "./GroupDragList";

export { PageDragList } from "./PageDragList";
export type { PageDragListProps } from "./PageDragList";

export {
  DragSorter,
  MultiContainerDragSorter,
  SortableItem,
  DragHandle,
  SortableMoveControls,
  DragLiveRegion,
  MoveButtons,
  GroupDropZone,
  groupDropId,
  formatDragAnnounce,
  swapAdjacent,
  buildAdjacentSwapItems,
  computeDropPosition,
  rebalance,
  crossParentMove,
  POSITION_STEP,
} from "./DragSorter";

export type {
  DragSorterProps,
  MultiContainerDragSorterProps,
  DragContainer,
  DragStrategy,
  SortableItemProps,
  DragHandleProps,
  SortableMoveControlsProps,
  GroupDropZoneProps,
} from "./DragSorter";

export type { MoveButtonsProps } from "./MoveButtons";
export type { MoveDirection, PositionedItem } from "./drag-logic";

/** Dynamic import entry for editMode-gated chunk (design.md §10.1). */
export function loadDragSorter() {
  return import("./DragSorter");
}

/** Dynamic import entry for edit chrome (forms + multi-drag shell). */
export function loadEditChrome() {
  return import("./EditChrome");
}
