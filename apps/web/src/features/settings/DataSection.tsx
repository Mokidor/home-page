import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { apiClient } from "../../api/client";
import { useT } from "../../copy";
import { useUiStore } from "../../hooks/useUiStore";
import { buildImportBody, type ImportStrategy } from "./import-request";

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB client-side guard

/** Export scope: everything vs the currently active page's subtree (v3 §E). */
export type ExportScope = "full" | "page";

/** Export URL for a scope; page scope uses scope=tree + pageSlug filter. */
export function buildExportUrl(
  scope: ExportScope,
  activePageSlug: string | null,
): string {
  if (scope === "page" && activePageSlug) {
    return `/api/export?scope=tree&pageSlug=${encodeURIComponent(activePageSlug)}`;
  }
  return "/api/export?scope=full";
}

export function DataSection() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const t = useT();
  const activePageSlug = useUiStore((s) => s.activePageSlug);

  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [scope, setScope] = useState<ExportScope>("full");
  const [strategy, setStrategy] = useState<ImportStrategy>("merge");
  const strategyRef = useRef<ImportStrategy>(strategy);
  strategyRef.current = strategy;

  /**
   * Settings slice is opt-in and labelled: importing it overwrites appearance
   * settings (custom CSS, wallpaper, theme preset). The server additionally
   * refuses to write `visitor_mode` in merge mode, so a bundle can never
   * silently change whether guests can read the site.
   */
  const [includeSettings, setIncludeSettings] = useState(false);
  const includeSettingsRef = useRef(includeSettings);
  includeSettingsRef.current = includeSettings;

  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingBundle, setPendingBundle] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      const data = await apiClient.get<unknown>(
        buildExportUrl(scope, activePageSlug),
      );
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const scopeTag =
        scope === "page" && activePageSlug ? `-${activePageSlug}` : "";
      a.href = url;
      a.download = `beacon-export${scopeTag}-${date}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("data.exportFailed"));
    } finally {
      setExporting(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSuccess(null);

    if (file.size > MAX_FILE_BYTES) {
      setError(t("data.fileTooLarge"));
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const bundle = JSON.parse(reader.result as string);
        if (strategyRef.current === "replace") {
          setPendingBundle(bundle);
          setShowConfirm(true);
        } else {
          void doImport(bundle, "merge");
        }
      } catch {
        setError(t("data.parseFailed"));
      }
    };
    reader.readAsText(file);
    // Reset input so same file can be re-selected
    e.target.value = "";
  }

  async function doImport(bundle: unknown, strat: ImportStrategy) {
    setImporting(true);
    setError(null);
    try {
      // Slice selection lives in import-request.ts (settings stays opt-in so a
      // merge import cannot quietly overwrite appearance keys).
      const body = buildImportBody(bundle, strat, includeSettingsRef.current);
      const data = await apiClient.post<{
        ok: boolean;
        counts: Record<string, number>;
        note?: string;
      }>("/api/import", body);
      const counts = data.counts;
      const base = t("data.importSuccess", {
        pages: counts.pages ?? 0,
        groups: counts.groups ?? 0,
        links: counts.links ?? 0,
      });
      setSuccess(data.note ? `${base}。${data.note}` : base);
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : t("data.importFailed"));
    } finally {
      setImporting(false);
      setShowConfirm(false);
      setPendingBundle(null);
    }
  }

  return (
    <section className="bs-settings-section" data-section="data">
      <h3 className="bs-settings-section-title">{t("data.title")}</h3>

      <p className="bs-data-hint">{t("data.hint")}</p>

      <div className="bs-data-strategy" data-testid="export-scope">
        <span className="bs-data-strategy-label">{t("data.scopeLabel")}</span>
        <label className="bs-data-strategy-label">
          <input
            type="radio"
            name="export-scope"
            checked={scope === "full"}
            onChange={() => setScope("full")}
          />
          {t("data.scopeFull")}
        </label>
        <label className="bs-data-strategy-label">
          <input
            type="radio"
            name="export-scope"
            checked={scope === "page"}
            disabled={!activePageSlug}
            onChange={() => setScope("page")}
          />
          {t("data.scopePage")}
          {activePageSlug ? ` (${activePageSlug})` : ""}
        </label>
      </div>

      <div className="bs-data-actions">
        <button
          type="button"
          className="bs-settings-btn"
          onClick={() => void handleExport()}
          disabled={exporting}
          data-testid="export-btn"
        >
          {exporting ? t("data.exporting") : t("data.export")}
        </button>

        <button
          type="button"
          className="bs-settings-btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={importing}
        >
          {importing ? t("data.importing") : t("data.import")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: "none" }}
          onChange={handleFileChange}
          data-testid="import-input"
        />
      </div>

      <div className="bs-data-strategy">
        <label className="bs-data-strategy-label">
          <input
            type="radio"
            name="import-strategy"
            checked={strategy === "merge"}
            onChange={() => setStrategy("merge")}
          />
          {t("data.strategyMerge")}
        </label>
        <label className="bs-data-strategy-label">
          <input
            type="radio"
            name="import-strategy"
            checked={strategy === "replace"}
            onChange={() => setStrategy("replace")}
          />
          {t("data.strategyReplace")}
        </label>
      </div>

      <div className="bs-data-strategy">
        <label className="bs-data-strategy-label">
          <input
            type="checkbox"
            checked={includeSettings}
            onChange={(e) => setIncludeSettings(e.target.checked)}
            data-testid="import-include-settings"
          />
          {t("data.includeSettings")}
        </label>
        <p className="bs-data-hint">{t("data.visitorModeHint")}</p>
      </div>

      {error && (
        <p className="bs-settings-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="bs-data-success" role="status">
          {success}
        </p>
      )}

      {showConfirm && (
        <div
          className="bs-data-confirm"
          role="dialog"
          aria-modal="true"
          aria-label={t("data.confirmReplaceTitle")}
        >
          <p>{t("data.confirmReplaceBody")}</p>
          <div className="bs-data-confirm-actions">
            <button
              type="button"
              className="bs-settings-btn bs-settings-btn-danger"
              onClick={() => void doImport(pendingBundle, "replace")}
              disabled={importing}
            >
              {t("data.confirmReplace")}
            </button>
            <button
              type="button"
              className="bs-settings-btn"
              onClick={() => {
                setShowConfirm(false);
                setPendingBundle(null);
              }}
            >
              {t("form.cancel")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
