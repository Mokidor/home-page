/**
 * Admin settings overlay (Requirements 23.1–23.6).
 * Sections: preset, color scheme, visitor mode, engines.
 * Isolated CSS scope via `.bs-settings*` (not Theme Contract `.hp-*`).
 */

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import type {
  ColorScheme,
  CreateEngineInput,
  Engine,
  SettingsPutInput,
  ThemePresetId,
  WallpaperConfig,
} from "@beacon/shared";
import { createEngineSchema } from "@beacon/shared";
import { APP_VERSION } from "@beacon/shared";
import { X } from "lucide-react";

import { apiClient } from "../../api/client";
import {
  mutationErrorMessage,
  useCreateEngineMutation,
  useDeleteEngineMutation,
  useUpdateEngineMutation,
  useUpdateSettingsMutation,
} from "../../api/mutations";
import { useBootstrapQuery } from "../../api/queries";
import { LOCALES, useT, type Locale } from "../../copy";
import { useUiStore } from "../../hooks/useUiStore";
import { notifyDialogClose, notifyDialogOpen } from "../edit/EditModeToggle";
import { focusFirstInteractive, trapTabKey } from "./focus-trap";
import "./settings-panel.css";
import { DataSection } from "./DataSection";
import { WallpaperSection } from "./WallpaperSection";
import { WeatherSettingsSection } from "./WeatherSettingsSection";
import { VaultSettingsSection } from "./VaultSettingsSection";
import { CssSection } from "../theme/CssSection";
import { CardSizeSettingsSection } from "../cards/CardSizeControl";

// Single source in @beacon/shared (v3 §E); re-exported for tests/back-compat.
export { APP_VERSION };

const PRESETS: { id: ThemePresetId; label: string }[] = [
  { id: "aperture", label: "Aperture" },
  { id: "signal", label: "Signal" },
  { id: "ledger", label: "Ledger" },
];

const SCHEME_IDS: ColorScheme[] = ["auto", "dark", "light"];

/** Language endonyms — shown in their own script, not localized. */
const LOCALE_LABELS: Record<Locale, string> = {
  "zh-CN": "中文",
  en: "English",
};

export interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
  /** Element that opened the panel; receives focus on Esc close. */
  returnFocusRef?: RefObject<HTMLElement | null>;
  /**
   * Optional overrides for section isolation tests.
   * When `null`, that section shows an error and the rest remain usable.
   */
  settingsOverride?: Record<string, unknown> | null;
  enginesOverride?: Engine[] | null;
  settingsError?: string | null;
  enginesError?: string | null;
  backendVersion?: string;
}

function readPreset(settings: Record<string, unknown> | undefined): ThemePresetId {
  const v = settings?.preset;
  if (v === "aperture" || v === "signal" || v === "ledger") return v;
  return "aperture";
}

function readScheme(settings: Record<string, unknown> | undefined): ColorScheme {
  const v = settings?.color_scheme;
  if (v === "auto" || v === "dark" || v === "light") return v;
  return "auto";
}

function readVisitorMode(settings: Record<string, unknown> | undefined): boolean {
  return settings?.visitor_mode === true;
}

function readSchemaVersion(settings: Record<string, unknown> | undefined): string {
  const v = settings?.schema_version;
  if (typeof v === "number" || typeof v === "string") return String(v);
  return "—";
}

/**
 * Overlay settings panel with focus trap and Esc return-focus.
 */
export function SettingsPanel({
  open,
  onClose,
  returnFocusRef,
  settingsOverride,
  enginesOverride,
  settingsError: settingsErrorProp,
  enginesError: enginesErrorProp,
  backendVersion: backendVersionProp,
}: SettingsPanelProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const { data, isError: bootstrapError, error: bootstrapErr } = useBootstrapQuery();

  const t = useT();
  const locale = useUiStore((s) => s.locale);
  const setLocale = useUiStore((s) => s.setLocale);

  const [serverError, setServerError] = useState<string | null>(null);
  const [backendInfo, setBackendInfo] = useState(backendVersionProp ?? APP_VERSION);
  const [addOpen, setAddOpen] = useState(false);
  const [engineName, setEngineName] = useState("");
  const [engineUrl, setEngineUrl] = useState("https://example.com/search?q={q}");
  const [engineBang, setEngineBang] = useState("");
  const [engineIcon, setEngineIcon] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const updateSettings = useUpdateSettingsMutation((msg) => setServerError(msg));
  const createEngine = useCreateEngineMutation((msg) => setServerError(msg));
  const updateEngine = useUpdateEngineMutation((msg) => setServerError(msg));
  const deleteEngine = useDeleteEngineMutation((msg) => setServerError(msg));

  const settingsFailed =
    settingsOverride === null ||
    settingsErrorProp != null ||
    (settingsOverride === undefined && bootstrapError);
  const enginesFailed =
    enginesOverride === null ||
    enginesErrorProp != null ||
    (enginesOverride === undefined && bootstrapError);

  const settingsError =
    settingsErrorProp ??
    (settingsOverride === null
      ? t("settings.failed")
      : bootstrapError
        ? mutationErrorMessage(bootstrapErr)
        : null);

  const enginesError =
    enginesErrorProp ??
    (enginesOverride === null
      ? t("settings.enginesFailed")
      : bootstrapError
        ? mutationErrorMessage(bootstrapErr)
        : null);

  const settings = useMemo(() => {
    if (settingsFailed) return undefined;
    if (settingsOverride !== undefined && settingsOverride !== null) {
      return settingsOverride;
    }
    return data?.settings as Record<string, unknown> | undefined;
  }, [data?.settings, settingsFailed, settingsOverride]);

  const engines = useMemo(() => {
    if (enginesFailed) return [] as Engine[];
    if (enginesOverride !== undefined && enginesOverride !== null) {
      return enginesOverride.slice().sort((a, b) => a.position - b.position);
    }
    return (data?.engines ?? []).slice().sort((a, b) => a.position - b.position);
  }, [data?.engines, enginesFailed, enginesOverride]);

  const preset = readPreset(settings);
  const scheme = readScheme(settings);
  const visitorMode = readVisitorMode(settings);
  const schemaVersion = readSchemaVersion(settings);

  const schemeLabels: Record<ColorScheme, string> = {
    auto: t("settings.scheme.auto"),
    dark: t("settings.scheme.dark"),
    light: t("settings.scheme.light"),
  };

  const changeLocale = (next: Locale) => {
    if (next === locale) return;
    setLocale(next); // instant
    putSetting({ locale: next }); // persist (optimistic)
  };

  // Notify edit-mode Esc handler that a dialog is open
  useEffect(() => {
    if (!open) return;
    notifyDialogOpen();
    return () => notifyDialogClose();
  }, [open]);

  // Initial focus + backend version fetch
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (panel) {
      // defer so panel is in DOM
      requestAnimationFrame(() => focusFirstInteractive(panel));
    }

    if (backendVersionProp) {
      setBackendInfo(backendVersionProp);
      return;
    }

    let cancelled = false;
    apiClient
      .get<{ status: string; schemaVersion: number | string }>("/api/health")
      .then((health) => {
        if (cancelled) return;
        setBackendInfo(
          `API ${health.status} · v${APP_VERSION} · health schema ${String(health.schemaVersion)}`,
        );
      })
      .catch(() => {
        if (!cancelled) setBackendInfo(`v${APP_VERSION}`);
      });
    return () => {
      cancelled = true;
    };
  }, [open, backendVersionProp]);

  const close = useCallback(() => {
    onClose();
    // Return focus to entry after unmount paint
    requestAnimationFrame(() => {
      returnFocusRef?.current?.focus();
    });
  }, [onClose, returnFocusRef]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (panelRef.current) {
        trapTabKey(panelRef.current, e, document.activeElement);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, close]);

  const putSetting = (patch: SettingsPutInput) => {
    setServerError(null);
    updateSettings.mutate(patch);
  };

  const onAddEngine = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const input: CreateEngineInput = {
      name: engineName.trim(),
      urlTemplate: engineUrl.trim(),
      bang: engineBang.trim() ? engineBang.trim() : null,
      // Empty = auto-derive the engine's favicon (see engine-icon.ts).
      icon: engineIcon.trim() ? engineIcon.trim() : null,
    };
    const parsed = createEngineSchema.safeParse(input);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? t("settings.invalidEngine"));
      return;
    }
    createEngine.mutate(parsed.data, {
      onSuccess: () => {
        setEngineName("");
        setEngineUrl("https://example.com/search?q={q}");
        setEngineBang("");
        setEngineIcon("");
        setAddOpen(false);
      },
      // Surface server rejections (e.g. 409 bang conflict) on the form itself —
      // the panel-level toast is far from the inputs and reads as "nothing
      // happened" while the form stays open.
      onError: (err) => setFormError(mutationErrorMessage(err)),
    });
  };

  if (!open) return null;

  return (
    <div
      className="bs-settings-backdrop"
      role="presentation"
      data-settings-open="true"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) close();
      }}
    >
      <div
        ref={panelRef}
        className="bs-settings-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="settings-panel"
      >
        <header className="bs-settings-header">
          <h2 id={titleId} className="bs-settings-title">
            {t("settings.title")}
          </h2>
          <button
            type="button"
            className="bs-settings-close"
            aria-label={t("settings.close")}
            onClick={close}
          >
            <X size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <div className="bs-settings-body">
          {serverError ? (
            <p className="bs-settings-toast" role="alert">
              {serverError}
            </p>
          ) : null}

          {/* --- Preset --- */}
          <section className="bs-settings-section" data-section="preset">
            <h3 className="bs-settings-section-title">{t("settings.themePreset")}</h3>
            {settingsFailed ? (
              <p className="bs-settings-error" role="alert">
                {settingsError ?? t("settings.failed")}
              </p>
            ) : (
              <div className="bs-settings-row" role="group" aria-label={t("settings.themePreset")}>
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="bs-settings-choice"
                    data-active={preset === p.id ? "true" : undefined}
                    aria-pressed={preset === p.id}
                    disabled={updateSettings.isPending}
                    onClick={() => {
                      if (p.id !== preset) putSetting({ preset: p.id });
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* --- Color scheme --- */}
          <section className="bs-settings-section" data-section="color_scheme">
            <h3 className="bs-settings-section-title">{t("settings.colorScheme")}</h3>
            {settingsFailed ? (
              <p className="bs-settings-error" role="alert">
                {settingsError ?? t("settings.failed")}
              </p>
            ) : (
              <div className="bs-settings-row" role="group" aria-label={t("settings.colorScheme")}>
                {SCHEME_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="bs-settings-choice"
                    data-active={scheme === id ? "true" : undefined}
                    aria-pressed={scheme === id}
                    disabled={updateSettings.isPending}
                    onClick={() => {
                      if (id !== scheme) putSetting({ color_scheme: id });
                    }}
                  >
                    {schemeLabels[id]}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* --- Card size --- */}
          <CardSizeSettingsSection />

          {/* --- Language --- */}
          <section className="bs-settings-section" data-section="locale">
            <h3 className="bs-settings-section-title">{t("settings.language")}</h3>
            <div className="bs-settings-row" role="group" aria-label={t("settings.language")}>
              {LOCALES.map((loc) => (
                <button
                  key={loc}
                  type="button"
                  className="bs-settings-choice"
                  data-active={locale === loc ? "true" : undefined}
                  data-locale={loc}
                  aria-pressed={locale === loc}
                  disabled={updateSettings.isPending}
                  onClick={() => changeLocale(loc)}
                >
                  {LOCALE_LABELS[loc]}
                </button>
              ))}
            </div>
          </section>

          {/* --- Visitor mode --- */}
          <section className="bs-settings-section" data-section="visitor_mode">
            <h3 className="bs-settings-section-title">{t("settings.visitorMode")}</h3>
            {settingsFailed ? (
              <p className="bs-settings-error" role="alert">
                {settingsError ?? t("settings.failed")}
              </p>
            ) : (
              <div className="bs-settings-toggle">
                <span className="bs-settings-toggle-label" id={`${titleId}-visitor`}>
                  {t("settings.visitorAllow")}
                </span>
                <button
                  type="button"
                  className="bs-settings-switch"
                  role="switch"
                  aria-checked={visitorMode}
                  aria-labelledby={`${titleId}-visitor`}
                  disabled={updateSettings.isPending}
                  onClick={() => putSetting({ visitor_mode: !visitorMode })}
                />
              </div>
            )}
          </section>

          {/* --- Wallpaper --- */}
          <WallpaperSection wallpaper={settings?.wallpaper as WallpaperConfig | null | undefined} />

          {/* --- Weather API --- */}
          <WeatherSettingsSection />

          {/* --- Hidden group vault --- */}
          <VaultSettingsSection />

          {/* --- Custom CSS --- */}
          <CssSection />

          {/* --- Engines --- */}
          <section className="bs-settings-section" data-section="engines">
            <h3 className="bs-settings-section-title">{t("settings.searchEngines")}</h3>
            {enginesFailed ? (
              <p className="bs-settings-error" role="alert">
                {enginesError ?? t("settings.enginesFailed")}
              </p>
            ) : (
              <>
                <ul className="bs-settings-engine-list">
                  {engines.map((engine) => (
                    <li key={engine.id} className="bs-settings-engine-item">
                      <div className="bs-settings-engine-meta">
                        <span className="bs-settings-engine-name">
                          {engine.name}
                          {engine.isDefault ? ` ${t("settings.isDefault")}` : ""}
                        </span>
                        <span className="bs-settings-engine-bang">
                          {engine.bang ? `!${engine.bang}` : t("settings.noBang")}
                        </span>
                      </div>
                      <div className="bs-settings-engine-actions">
                        {!engine.isDefault ? (
                          <button
                            type="button"
                            className="bs-settings-btn"
                            disabled={updateEngine.isPending}
                            onClick={() =>
                              updateEngine.mutate({ id: engine.id, isDefault: true })
                            }
                          >
                            {t("settings.setDefault")}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="bs-settings-btn bs-settings-btn-danger"
                          disabled={deleteEngine.isPending || engines.length <= 1}
                          onClick={() => deleteEngine.mutate(engine.id)}
                        >
                          {t("settings.delete")}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                {addOpen ? (
                  <form className="bs-settings-form" onSubmit={onAddEngine} noValidate>
                    <div className="bs-settings-field">
                      <label htmlFor={`${titleId}-ename`}>{t("settings.engineName")}</label>
                      <input
                        id={`${titleId}-ename`}
                        value={engineName}
                        onChange={(ev) => setEngineName(ev.target.value)}
                        required
                        autoComplete="off"
                      />
                    </div>
                    <div className="bs-settings-field">
                      <label htmlFor={`${titleId}-eurl`}>{t("settings.engineUrl")}</label>
                      <input
                        id={`${titleId}-eurl`}
                        value={engineUrl}
                        onChange={(ev) => setEngineUrl(ev.target.value)}
                        required
                        autoComplete="off"
                        spellCheck={false}
                        aria-describedby={`${titleId}-eurl-hint`}
                      />
                      <p className="bs-settings-hint" id={`${titleId}-eurl-hint`}>
                        {t("settings.engineUrlHint")}
                      </p>
                    </div>
                    <div className="bs-settings-field">
                      <label htmlFor={`${titleId}-ebang`}>{t("settings.engineBang")}</label>
                      <input
                        id={`${titleId}-ebang`}
                        value={engineBang}
                        onChange={(ev) => setEngineBang(ev.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="gh"
                        aria-describedby={`${titleId}-ebang-hint`}
                      />
                      <p className="bs-settings-hint" id={`${titleId}-ebang-hint`}>
                        {t("settings.engineBangHint")}
                      </p>
                    </div>
                    <div className="bs-settings-field">
                      <label htmlFor={`${titleId}-eicon`}>{t("settings.engineIcon")}</label>
                      <input
                        id={`${titleId}-eicon`}
                        value={engineIcon}
                        onChange={(ev) => setEngineIcon(ev.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="Search"
                        aria-describedby={`${titleId}-eicon-hint`}
                      />
                      <p className="bs-settings-hint" id={`${titleId}-eicon-hint`}>
                        {t("settings.engineIconHint")}
                      </p>
                    </div>
                    {formError ? (
                      <p className="bs-settings-error" role="alert">
                        {formError}
                      </p>
                    ) : null}
                    <div className="bs-settings-form-actions">
                      <button
                        type="submit"
                        className="bs-settings-btn bs-settings-btn-primary"
                        disabled={createEngine.isPending}
                      >
                        {t("settings.addEngine")}
                      </button>
                      <button
                        type="button"
                        className="bs-settings-btn"
                        onClick={() => setAddOpen(false)}
                      >
                        {t("form.cancel")}
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="bs-settings-btn"
                    onClick={() => setAddOpen(true)}
                  >
                    {t("settings.addEngine")}
                  </button>
                )}
              </>
            )}
          </section>

          {/* --- Data management --- */}
          <DataSection />

          <footer className="bs-settings-footer" data-testid="settings-meta">
            <span>schema_version: {settingsFailed ? "—" : schemaVersion}</span>
            <span>Backend: {backendInfo}</span>
          </footer>
        </div>
      </div>
    </div>
  );
}

export default SettingsPanel;
