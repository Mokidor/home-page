import { useEffect, useId, useRef } from "react";

import { useT } from "../../copy";
import { deleteConfirmMessage } from "./form-utils";

export interface ConfirmDialogProps {
  open: boolean;
  /** Display name of the entity being deleted. */
  targetName: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Optional override of the default delete copy. */
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

/**
 * Modal confirm for destructive actions (Requirement 20.5).
 * Message always includes the target name unless `message` is provided.
 */
export function ConfirmDialog({
  open,
  targetName,
  onConfirm,
  onCancel,
  message,
  confirmLabel,
  cancelLabel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const t = useT();

  useEffect(() => {
    if (!open) return;
    confirmRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Esc") {
        // Same-target capture listeners (EditChrome panel) must not also fire.
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onCancel();
      }
    };
    // Register last so we run after older capture listeners on the same target
    // when using stopImmediatePropagation from this handler — actually same-target
    // order is registration order; register in bubble? Use capture + stopImmediate
    // only works if we run first. Prefer capture with high priority by registering late.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onCancel]);

  if (!open) return null;

  const body = message ?? deleteConfirmMessage(targetName);

  return (
    <div className="hp-dialog-backdrop" role="presentation" data-dialog-open="true">
      <div
        className="hp-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-confirm-target={targetName}
      >
        <h2 id={titleId} className="hp-dialog-title">
          {t("confirm.title")}
        </h2>
        <p className="hp-dialog-body" data-testid="confirm-message">
          {body}
        </p>
        <div className="hp-dialog-actions">
          <button type="button" className="hp-btn hp-btn-ghost" onClick={onCancel}>
            {cancelLabel ?? t("confirm.cancel")}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className="hp-btn hp-btn-danger"
            onClick={onConfirm}
          >
            {confirmLabel ?? t("confirm.delete")}
          </button>
        </div>
      </div>
    </div>
  );
}
