/**
 * Settings entry control — dynamically imports SettingsPanel on click (R23.1 / §10.1).
 * Admin-only: absent from DOM for guests (R10.4 / R10.5).
 */

import { useCallback, useRef, useState, type ComponentType } from "react";
import { Settings } from "lucide-react";

import { useBootstrapQuery } from "../../api/queries";
import { useT } from "../../copy";
import type { SettingsPanelProps } from "./SettingsPanel";
import "./settings-panel.css";

type PanelComponent = ComponentType<SettingsPanelProps>;

export interface SettingsEntryProps {
  /** Force authenticated (tests). Defaults to bootstrap.authenticated. */
  authenticated?: boolean;
}

/**
 * Top-level settings button. Loads SettingsPanel chunk only when opened.
 */
export function SettingsEntry({ authenticated: authenticatedProp }: SettingsEntryProps) {
  const { data } = useBootstrapQuery();
  const authenticated = authenticatedProp ?? data?.authenticated === true;
  const t = useT();

  const btnRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [Panel, setPanel] = useState<PanelComponent | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onOpen = useCallback(async () => {
    setLoadError(null);
    if (Panel) {
      setOpen(true);
      return;
    }
    setLoading(true);
    try {
      const mod = await import("./SettingsPanel");
      setPanel(() => mod.SettingsPanel);
      setOpen(true);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, [Panel]);

  if (!authenticated) {
    return null;
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="bs-settings-entry"
        aria-label={t("settings.open")}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-settings-entry="true"
        disabled={loading}
        onClick={() => void onOpen()}
      >
        <Settings size={20} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {loadError ? (
        <span className="bs-settings-error" role="alert">
          {loadError}
        </span>
      ) : null}
      {open && Panel ? (
        <Panel
          open={open}
          onClose={() => setOpen(false)}
          returnFocusRef={btnRef}
        />
      ) : null}
    </>
  );
}
