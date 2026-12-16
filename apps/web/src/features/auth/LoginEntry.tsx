/**
 * Top-right guest login entry (R10.5).
 * Absent from DOM when authenticated — write controls remain admin-only elsewhere.
 * Login dialog: focus trap + return focus + Esc (R7-H1 parity with Settings).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { UserRound } from "lucide-react";

import { useBootstrapQuery } from "../../api/queries";
import { useT } from "../../copy";
import { lucideIconProps } from "../../lib/lucide";
import {
  focusFirstInteractive,
  trapTabKey,
} from "../settings/focus-trap";
import { LoginForm } from "./LoginForm";
import "./auth.css";

export type LoginEntryProps = {
  /**
   * Force auth state (tests). Defaults to bootstrap.authenticated.
   * When true, component returns null (guest entry removed from DOM).
   */
  authenticated?: boolean;
  /** Start with dialog open (tests). */
  defaultOpen?: boolean;
};

/**
 * Guest-only control: Login button top-right; dialog hosts LoginForm.
 * Admin / authenticated sessions render nothing.
 */
export function LoginEntry({
  authenticated: authenticatedProp,
  defaultOpen = false,
}: LoginEntryProps) {
  const { data } = useBootstrapQuery();
  const authenticated =
    authenticatedProp ?? data?.authenticated === true;
  const t = useT();

  const [open, setOpen] = useState(defaultOpen);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    // Return focus to the entry button after close (R7-H1).
    requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (authenticated) {
      setOpen(false);
    }
  }, [authenticated]);

  useEffect(() => {
    if (!open) return;

    const dialog = dialogRef.current;
    requestAnimationFrame(() => {
      if (dialog) focusFirstInteractive(dialog);
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Esc") {
        e.preventDefault();
        close();
        return;
      }
      if (dialog) {
        trapTabKey(dialog, e, document.activeElement);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (authenticated) {
    return null;
  }

  return (
    <div className="hp-login-entry" data-auth="login-entry" data-guest="true">
      <button
        ref={triggerRef}
        type="button"
        className="hp-login-entry-btn"
        data-action="open-login"
        aria-label={t("login.entry")}
        onClick={() => setOpen(true)}
      >
        <UserRound {...lucideIconProps(16)} aria-hidden />
        <span>{t("login.entry")}</span>
      </button>

      {open ? (
        <div
          className="hp-dialog-backdrop"
          role="presentation"
          data-auth="login-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div
            ref={dialogRef}
            className="hp-dialog hp-login-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="login-form-title"
          >
            <LoginForm onCancel={close} onSuccess={close} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
