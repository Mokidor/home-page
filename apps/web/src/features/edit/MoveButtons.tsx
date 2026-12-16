/**
 * Mobile up/down fallback for sortable rows (R21.6, R21.7).
 * Visible when viewport &lt; 768px (or forceShow) and edit mode is on.
 */

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useUiStore } from "../../hooks/useUiStore";
import { useT } from "../../copy";
import type { MoveDirection } from "./drag-logic";

export interface MoveButtonsProps {
  index: number;
  total: number;
  /** Accessible name fragment, e.g. link title. */
  itemLabel?: string;
  onMove: (direction: MoveDirection) => void;
  /** Force render (tests / story). Default: max-width 768px media query. */
  forceShow?: boolean;
  /** Override editMode from store (tests). */
  editMode?: boolean;
  disabled?: boolean;
}

/**
 * Renders "Move up" / "Move down" with aria-label when mobile + edit mode.
 * Guest / non-edit: returns null (controls not in DOM).
 */
export function MoveButtons({
  index,
  total,
  itemLabel,
  onMove,
  forceShow = false,
  editMode: editModeProp,
  disabled = false,
}: MoveButtonsProps) {
  const storeEdit = useUiStore((s) => s.editMode);
  const editMode = editModeProp ?? storeEdit;
  const isMobile = useMediaQuery("(max-width: 768px)");
  const t = useT();
  const show = editMode && (forceShow || isMobile);

  if (!show || total <= 0) {
    return null;
  }

  const suffix = itemLabel ? ` ${itemLabel}` : "";
  const atStart = index <= 0;
  const atEnd = index >= total - 1;

  return (
    <div className="hp-move-buttons" data-move-buttons="true">
      <button
        type="button"
        className="hp-btn hp-btn-ghost hp-move-btn"
        aria-label={`${t("move.up")}${suffix}`}
        data-move="up"
        disabled={disabled || atStart}
        onClick={() => onMove("up")}
      >
        {t("move.upShort")}
      </button>
      <button
        type="button"
        className="hp-btn hp-btn-ghost hp-move-btn"
        aria-label={`${t("move.down")}${suffix}`}
        data-move="down"
        disabled={disabled || atEnd}
        onClick={() => onMove("down")}
      >
        {t("move.downShort")}
      </button>
    </div>
  );
}
