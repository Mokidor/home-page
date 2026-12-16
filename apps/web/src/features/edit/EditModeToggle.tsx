import { useCallback, useEffect, useRef, useState } from "react";

import { useBootstrapQuery } from "../../api/queries";
import { useUiStore } from "../../hooks/useUiStore";
import { useT } from "../../copy";
import { lucideIconProps } from "../../lib/lucide";
import { Check, Pencil } from "lucide-react";
import { shouldExitEditModeOnEsc } from "./form-utils";

export interface EditModeToggleProps {
  /**
   * Force authenticated state (tests). Defaults to bootstrap.authenticated.
   */
  authenticated?: boolean;
  /**
   * When true, Esc will not exit edit mode (e.g. a form dialog is open).
   * Parent can also call `useEditDialogOpen` / set via prop.
   */
  dialogOpen?: boolean;
}

/**
 * Admin-only edit mode switch (Requirements 20.1, 20.7, 10.4).
 * Guest / unauthenticated: returns null — controls are absent from the DOM.
 */
export function EditModeToggle({
  authenticated: authenticatedProp,
  dialogOpen: dialogOpenProp = false,
}: EditModeToggleProps) {
  const { data } = useBootstrapQuery();
  const t = useT();
  const authenticated =
    authenticatedProp ?? data?.authenticated === true;

  const editMode = useUiStore((s) => s.editMode);
  const setEditMode = useUiStore((s) => s.setEditMode);

  // Nested dialog depth (panel + confirm + …). Boolean flag lost nested Esc (R06 H1).
  const depthRef = useRef(0);
  const [dialogDepth, setDialogDepth] = useState(0);
  const dialogOpen = dialogOpenProp || dialogDepth > 0;

  useEffect(() => {
    const onOpen = () => {
      depthRef.current += 1;
      setDialogDepth(depthRef.current);
    };
    const onClose = () => {
      depthRef.current = Math.max(0, depthRef.current - 1);
      setDialogDepth(depthRef.current);
    };
    window.addEventListener("beacon:dialog-open", onOpen);
    window.addEventListener("beacon:dialog-close", onClose);
    return () => {
      window.removeEventListener("beacon:dialog-open", onOpen);
      window.removeEventListener("beacon:dialog-close", onClose);
    };
  }, []);

  // Sync shell attribute for CSS (card outline / handles in edit mode).
  useEffect(() => {
    if (!authenticated) {
      document.documentElement.removeAttribute("data-edit-mode");
      return;
    }
    if (editMode) {
      document.documentElement.setAttribute("data-edit-mode", "true");
    } else {
      document.documentElement.removeAttribute("data-edit-mode");
    }
  }, [authenticated, editMode]);

  // Force-clear edit mode if session ends while editing.
  useEffect(() => {
    if (!authenticated && editMode) {
      setEditMode(false);
    }
  }, [authenticated, editMode, setEditMode]);

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (
        shouldExitEditModeOnEsc({
          editMode,
          dialogOpen,
          key: e.key,
        })
      ) {
        e.preventDefault();
        setEditMode(false);
      }
    },
    [editMode, dialogOpen, setEditMode],
  );

  useEffect(() => {
    if (!authenticated) return;
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authenticated, onKeyDown]);

  if (!authenticated) {
    return null;
  }

  return (
    <div className="hp-edit-toggle" data-edit-controls="true">
      <button
        type="button"
        className="hp-btn hp-edit-toggle-btn"
        aria-pressed={editMode}
        aria-label={editMode ? t("edit.toggle.done") : t("edit.toggle.edit")}
        data-edit-mode={editMode ? "true" : "false"}
        onClick={() => setEditMode(!editMode)}
      >
        {editMode ? <Check {...lucideIconProps(16)} aria-hidden /> : <Pencil {...lucideIconProps(16)} aria-hidden />}
      </button>
    </div>
  );
}

/** Notify EditModeToggle that a modal/dialog is open (blocks Esc-exit). */
export function notifyDialogOpen(): void {
  window.dispatchEvent(new Event("beacon:dialog-open"));
}

/** Notify EditModeToggle that a modal/dialog closed. */
export function notifyDialogClose(): void {
  window.dispatchEvent(new Event("beacon:dialog-close"));
}
