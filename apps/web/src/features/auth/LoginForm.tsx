/**
 * Admin login form (R9, R10.5; task 15.2).
 * Shows 401 wrong-password and 429 lockout with remaining seconds.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { loginRequestSchema, type LoginRequest } from "@beacon/shared";

import { BOOTSTRAP_KEY } from "../../api/queries";
import { useT } from "../../copy";
import { validateWithSchema } from "../edit/form-utils";
import { postLogin } from "./auth-api";
import { loginErrorFromUnknown } from "./login-errors";
import "./auth.css";

export type LoginFormProps = {
  /**
   * Injectable login (tests). Defaults to POST /api/auth/login.
   * Should throw LoginApiError / Error on failure.
   */
  onLogin?: (body: LoginRequest) => Promise<void>;
  onSuccess?: () => void;
  onCancel?: () => void;
  /** Optional title override. */
  title?: string;
};

export function LoginForm({
  onLogin,
  onSuccess,
  onCancel,
  title,
}: LoginFormProps) {
  const qc = useQueryClient();
  const t = useT();
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setServerError(null);

    const body: LoginRequest = { password };
    const validated = validateWithSchema(loginRequestSchema, body);
    if (!validated.ok) {
      setFieldErrors(validated.fieldErrors);
      return;
    }
    setFieldErrors({});

    setPending(true);
    try {
      if (onLogin) {
        await onLogin(validated.data);
      } else {
        await postLogin(validated.data);
      }
      await qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
      onSuccess?.();
    } catch (err) {
      setServerError(loginErrorFromUnknown(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      className="hp-form"
      onSubmit={onSubmit}
      noValidate
      data-auth="login-form"
    >
      <h2 className="hp-dialog-title" id="login-form-title">
        {title ?? t("login.title")}
      </h2>

      <div className="hp-field">
        <label htmlFor="login-password">{t("login.password")}</label>
        <input
          id="login-password"
          className="hp-input"
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(ev) => setPassword(ev.target.value)}
          required
          data-field="password"
        />
        {fieldErrors.password ? (
          <p className="hp-field-error" role="alert">
            {fieldErrors.password}
          </p>
        ) : null}
      </div>

      {serverError ? (
        <p
          className="hp-form-error"
          role="alert"
          data-server-error="true"
          data-login-error="true"
        >
          {serverError}
        </p>
      ) : null}

      <div className="hp-form-actions">
        {onCancel ? (
          <button
            type="button"
            className="hp-btn hp-btn-ghost"
            onClick={onCancel}
            disabled={pending}
            data-action="login-cancel"
          >
            {t("form.cancel")}
          </button>
        ) : null}
        <button
          type="submit"
          className="hp-btn hp-btn-primary"
          disabled={pending}
          data-action="login-submit"
        >
          {pending ? t("login.pending") : t("login.submit")}
        </button>
      </div>
    </form>
  );
}
