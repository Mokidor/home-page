/**
 * First-run setup wizard (R7.2, R7.6, R7.7; task 15.1).
 * Dynamically imported only from /setup route.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  setupRequestSchema,
  type SetupRequest,
  type ThemePresetId,
} from "@beacon/shared";

import { ApiClientError } from "../../api/client";
import { BOOTSTRAP_KEY } from "../../api/queries";
import { useT } from "../../copy";
import { validateWithSchema } from "../edit/form-utils";
import { postSetup } from "./auth-api";
import {
  passwordLengthError,
  SETUP_DEFAULT_PRESET,
  SETUP_DEFAULT_VISITOR_MODE,
  SETUP_PRESET_OPTIONS,
} from "./setup-defaults";
import "./auth.css";

export type SetupWizardProps = {
  /**
   * Injectable submit (tests). Defaults to POST /api/auth/setup.
   */
  onSetup?: (body: SetupRequest) => Promise<void>;
  /** Called after successful setup (before navigate). */
  onSuccess?: () => void;
  /** Skip react-router navigate (tests). */
  disableNavigate?: boolean;
};

export function SetupWizard({
  onSetup,
  onSuccess,
  disableNavigate = false,
}: SetupWizardProps) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const t = useT();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [preset, setPreset] = useState<ThemePresetId>(SETUP_DEFAULT_PRESET);
  const [visitorMode, setVisitorMode] = useState(SETUP_DEFAULT_VISITOR_MODE);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setServerError(null);

    const lengthErr = passwordLengthError(password);
    if (lengthErr) {
      setFieldErrors({ password: lengthErr });
      return;
    }
    if (password !== confirm) {
      setFieldErrors({ confirm: t("setup.confirmMismatch") });
      return;
    }

    const body: SetupRequest = {
      password,
      preset,
      visitor_mode: visitorMode,
    };

    const validated = validateWithSchema(setupRequestSchema, body);
    if (!validated.ok) {
      setFieldErrors(validated.fieldErrors);
      return;
    }
    setFieldErrors({});

    setPending(true);
    try {
      if (onSetup) {
        await onSetup(validated.data);
      } else {
        await postSetup(validated.data);
      }
      await qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
      onSuccess?.();
      if (!disableNavigate) {
        navigate("/", { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.body.error);
      } else if (err instanceof Error && err.message) {
        setServerError(err.message);
      } else {
        setServerError(t("setup.failed"));
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="hp-setup-card" data-auth="setup-wizard">
      <h1 className="hp-setup-title">{t("setup.title")}</h1>
      <p className="hp-setup-lead">{t("setup.lead")}</p>

      <form className="hp-form" onSubmit={onSubmit} noValidate>
        <div className="hp-field">
          <label htmlFor="setup-password">{t("setup.password")}</label>
          <input
            id="setup-password"
            className="hp-input"
            type="password"
            name="password"
            autoComplete="new-password"
            value={password}
            onChange={(ev) => setPassword(ev.target.value)}
            minLength={10}
            maxLength={128}
            required
            data-field="password"
          />
          {fieldErrors.password ? (
            <p className="hp-field-error" role="alert">
              {fieldErrors.password}
            </p>
          ) : null}
        </div>

        <div className="hp-field">
          <label htmlFor="setup-confirm">{t("setup.confirm")}</label>
          <input
            id="setup-confirm"
            className="hp-input"
            type="password"
            name="confirm"
            autoComplete="new-password"
            value={confirm}
            onChange={(ev) => setConfirm(ev.target.value)}
            minLength={10}
            maxLength={128}
            required
            data-field="confirm"
          />
          {fieldErrors.confirm ? (
            <p className="hp-field-error" role="alert">
              {fieldErrors.confirm}
            </p>
          ) : null}
        </div>

        <div className="hp-field">
          <span id="setup-preset-label">{t("settings.themePreset")}</span>
          <div
            className="hp-setup-presets"
            role="group"
            aria-labelledby="setup-preset-label"
            data-field="preset"
            data-default-preset={SETUP_DEFAULT_PRESET}
          >
            {SETUP_PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="hp-setup-preset"
                data-preset={opt.id}
                data-active={preset === opt.id ? "true" : "false"}
                aria-pressed={preset === opt.id}
                onClick={() => setPreset(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="hp-field">
          <label className="hp-setup-switch" htmlFor="setup-visitor-mode">
            <span>{t("setup.visitorMode")}</span>
            <input
              id="setup-visitor-mode"
              type="checkbox"
              name="visitor_mode"
              checked={visitorMode}
              onChange={(ev) => setVisitorMode(ev.target.checked)}
              data-field="visitor_mode"
              data-default-on={SETUP_DEFAULT_VISITOR_MODE ? "true" : "false"}
            />
          </label>
        </div>

        {serverError ? (
          <p className="hp-form-error" role="alert" data-server-error="true">
            {serverError}
          </p>
        ) : null}

        <div className="hp-form-actions">
          <button
            type="submit"
            className="hp-btn hp-btn-primary"
            disabled={pending}
            data-action="setup-submit"
          >
            {pending ? t("setup.pending") : t("setup.submit")}
          </button>
        </div>
      </form>
    </div>
  );
}
