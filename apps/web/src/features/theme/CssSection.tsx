/**
 * Custom theme CSS: live-preview editor, import/export, revision history.
 *
 * Injected into `#hp-user`, the highest-priority style node, so this section is
 * the most dangerous surface in the app — a bad rule can hide the panel you
 * would use to fix it. Three safeguards, in order of use:
 *   1. live PREVIEW writes the style node directly without persisting, so a
 *      mistake vanishes on reload;
 *   2. `?safecss` in the URL suppresses stored CSS for one page load;
 *   3. every save snapshots the previous CSS into css_revisions for rollback.
 */

import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { CssRevision } from "@beacon/shared";

import { apiClient } from "../../api/client";
import { mutationErrorMessage, useUpdateSettingsMutation } from "../../api/mutations";
import { useBootstrapQuery } from "../../api/queries";
import { useT } from "../../copy";
import { HP_STYLE_NODE_IDS } from "../../theme/contract";
import { isSafeCssModeFromLocation } from "../../theme/safe-css";
import {
  MAX_CSS_FILE_BYTES,
  cssExportFilename,
  formatRevisionTime,
  isCssDirty,
  validateCss,
} from "./css-editor-utils";

/** Editor chunk is fetched only when the section is expanded. */
const CssCodeEditor = lazy(() =>
  import("./CssCodeEditor").then((m) => ({ default: m.CssCodeEditor })),
);

/** Debounce before a keystroke reaches the live style node. */
const PREVIEW_DEBOUNCE_MS = 200;

function readSavedCss(settings: Record<string, unknown> | undefined): string {
  const raw = settings?.custom_css;
  return typeof raw === "string" ? raw : "";
}

export interface CssSectionProps {
  /** Test override; defaults to bootstrap settings. */
  settingsOverride?: Record<string, unknown>;
}

export function CssSection({ settingsOverride }: CssSectionProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data } = useBootstrapQuery();
  const settings = settingsOverride ?? (data?.settings as Record<string, unknown> | undefined);
  const savedCss = readSavedCss(settings);

  const updateSettings = useUpdateSettingsMutation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [buffer, setBuffer] = useState(savedCss);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<CssRevision[] | null>(null);
  const [busy, setBusy] = useState(false);

  const safeMode = isSafeCssModeFromLocation();
  const dirty = isCssDirty(buffer, savedCss);

  // Adopt the stored value when it changes underneath us (restore, import,
  // another tab) — but never clobber unsaved edits.
  const lastSavedRef = useRef(savedCss);
  if (lastSavedRef.current !== savedCss) {
    lastSavedRef.current = savedCss;
    if (!dirty) setBuffer(savedCss);
  }

  /**
   * Live preview: write the buffer straight into #hp-user without persisting.
   * Debounced so typing does not thrash style recalculation.
   *
   * Skipped in safe mode — the whole point of ?safecss is that no custom CSS
   * applies, and previewing would defeat the rescue.
   */
  useEffect(() => {
    if (!open || safeMode) return;
    const node = document.getElementById(HP_STYLE_NODE_IDS.user);
    if (!node) return;
    const id = window.setTimeout(() => {
      node.textContent = buffer;
    }, PREVIEW_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [buffer, open, safeMode]);

  // Leaving the editor restores whatever is actually stored, so an unsaved
  // preview cannot linger and look persisted.
  useEffect(() => {
    if (open) return;
    const node = document.getElementById(HP_STYLE_NODE_IDS.user);
    if (node && !safeMode) node.textContent = savedCss;
  }, [open, savedCss, safeMode]);

  async function loadRevisions() {
    try {
      const res = await apiClient.get<{ revisions: CssRevision[] }>(
        "/api/theme/css-revisions",
      );
      setRevisions(res.revisions);
    } catch (e) {
      setError(mutationErrorMessage(e));
    }
  }

  async function handleSave() {
    setError(null);
    setNotice(null);

    const check = validateCss(buffer);
    if (!check.ok) {
      setError(
        check.reason === "too-long"
          ? t("css.errorTooLong", { detail: check.detail ?? "" })
          : t("css.errorBraces"),
      );
      return;
    }

    setBusy(true);
    try {
      // Snapshot the CURRENT stored CSS first so this save is undoable.
      await apiClient.post("/api/theme/css-revisions");
      await new Promise<void>((resolve, reject) => {
        updateSettings.mutate(
          { custom_css: buffer },
          { onSuccess: () => resolve(), onError: (err) => reject(err) },
        );
      });
      setNotice(t("css.saved"));
      await loadRevisions();
    } catch (e) {
      setError(mutationErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function handleDiscard() {
    setBuffer(savedCss);
    setError(null);
    setNotice(null);
  }

  function handleExport() {
    const blob = new Blob([buffer], { type: "text/css" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = cssExportFilename();
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file
    if (!file) return;
    setError(null);
    setNotice(null);

    if (file.size > MAX_CSS_FILE_BYTES) {
      setError(t("css.errorFileTooLarge"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      const check = validateCss(text);
      if (!check.ok) {
        setError(
          check.reason === "too-long"
            ? t("css.errorTooLong", { detail: check.detail ?? "" })
            : t("css.errorBraces"),
        );
        return;
      }
      setBuffer(text);
      setNotice(t("css.imported"));
    };
    reader.onerror = () => setError(t("css.errorFileRead"));
    reader.readAsText(file);
  }

  async function handleRestore(id: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.post<{ ok: true; css: string }>(
        `/api/theme/css-revisions/${id}/restore`,
      );
      setBuffer(res.css);
      setNotice(t("css.restored"));
      await queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      await loadRevisions();
    } catch (e) {
      setError(mutationErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleClear() {
    setBuffer("");
    setError(null);
    setBusy(true);
    try {
      await apiClient.post("/api/theme/css-revisions");
      await new Promise<void>((resolve, reject) => {
        updateSettings.mutate(
          { custom_css: "" },
          { onSuccess: () => resolve(), onError: (err) => reject(err) },
        );
      });
      setNotice(t("css.cleared"));
      await loadRevisions();
    } catch (e) {
      setError(mutationErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="bs-settings-section" data-section="custom_css">
      <h3 className="bs-settings-section-title">{t("css.title")}</h3>

      {safeMode ? (
        <p className="bs-settings-toast" role="alert" data-testid="safecss-notice">
          {t("css.safeModeActive")}
        </p>
      ) : null}

      <p className="bs-data-hint">{t("css.hint")}</p>

      {!open ? (
        <div className="bs-data-actions">
          <button
            type="button"
            className="bs-settings-btn"
            data-testid="css-open"
            onClick={() => {
              setOpen(true);
              void loadRevisions();
            }}
          >
            {t("css.openEditor")}
          </button>
          {savedCss.length > 0 ? (
            <span className="bs-data-hint">
              {t("css.storedLength", { n: savedCss.length })}
            </span>
          ) : null}
        </div>
      ) : (
        <>
          <Suspense
            fallback={<p className="bs-data-hint">{t("css.loadingEditor")}</p>}
          >
            <CssCodeEditor
              value={buffer}
              onChange={setBuffer}
              ariaLabel={t("css.editorAria")}
            />
          </Suspense>

          <div className="bs-data-actions">
            <button
              type="button"
              className="bs-settings-btn bs-settings-btn-primary"
              onClick={() => void handleSave()}
              disabled={busy || !dirty}
              data-testid="css-save"
            >
              {busy ? t("css.saving") : t("css.save")}
            </button>
            <button
              type="button"
              className="bs-settings-btn"
              onClick={handleDiscard}
              disabled={busy || !dirty}
            >
              {t("css.discard")}
            </button>
            <button
              type="button"
              className="bs-settings-btn"
              onClick={handleExport}
              data-testid="css-export"
            >
              {t("css.export")}
            </button>
            <button
              type="button"
              className="bs-settings-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              {t("css.import")}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".css,text/css"
              style={{ display: "none" }}
              onChange={handleImportFile}
              data-testid="css-import-input"
            />
            <button
              type="button"
              className="bs-settings-btn bs-settings-btn-danger"
              onClick={() => void handleClear()}
              disabled={busy || savedCss.length === 0}
            >
              {t("css.clear")}
            </button>
            <button
              type="button"
              className="bs-settings-btn"
              onClick={() => setOpen(false)}
            >
              {t("css.close")}
            </button>
          </div>

          <p className="bs-data-hint">
            {dirty ? t("css.statusPreview") : t("css.statusSaved")}
          </p>

          {revisions && revisions.length > 0 ? (
            <div className="bs-css-revisions" data-testid="css-revisions">
              <h4 className="bs-settings-section-title">{t("css.history")}</h4>
              <ul className="bs-css-revision-list">
                {revisions.map((rev) => (
                  <li key={rev.id} className="bs-css-revision">
                    <span className="bs-css-revision-meta">
                      {formatRevisionTime(rev.createdAt)} · {rev.length}B
                    </span>
                    <code className="bs-css-revision-preview">
                      {rev.preview || t("css.emptyRevision")}
                    </code>
                    <button
                      type="button"
                      className="bs-settings-btn"
                      onClick={() => void handleRestore(rev.id)}
                      disabled={busy}
                    >
                      {t("css.restore")}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}

      {error ? (
        <p className="bs-settings-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="bs-data-success" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}

export default CssSection;
