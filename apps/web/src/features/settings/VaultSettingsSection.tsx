/**
 * Hidden group vault configuration section inside SettingsPanel.
 * Lets admins toggle the search-bar passphrase trigger, customize the
 * passphrase (default "888"), and customize the hidden group's title.
 */

import { useEffect, useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DEFAULT_VAULT_GROUP_NAME,
  DEFAULT_VAULT_PASSPHRASE,
  type VaultConfigPutInput,
  type VaultConfigResponse,
} from "@beacon/shared";

import { apiClient, ApiClientError } from "../../api/client";
import { useT } from "../../copy";
import { useVaultStore } from "../vault/vault-store";
import "./vault-settings.css";

export function VaultSettingsSection() {
  const t = useT();
  const qc = useQueryClient();
  const fieldId = useId();

  const [groupName, setGroupName] = useState<string>(DEFAULT_VAULT_GROUP_NAME);
  const [passphrase, setPassphrase] = useState("");
  const [syncedName, setSyncedName] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const { data: config, isError: loadFailed } = useQuery({
    queryKey: ["vault-config"],
    queryFn: ({ signal }) =>
      apiClient.get<VaultConfigResponse>("/api/vault/config", { signal }),
    staleTime: 30_000,
    retry: 1,
  });

  useEffect(() => {
    if (!config) return;
    useVaultStore.getState().syncMeta(config.meta);
    if (!syncedName) {
      setGroupName(config.groupName);
      setSyncedName(true);
    }
  }, [config, syncedName]);

  const saveMutation = useMutation({
    mutationFn: (payload: VaultConfigPutInput) =>
      apiClient.put<VaultConfigResponse>("/api/vault/config", payload),
    onSuccess: (next, variables) => {
      qc.setQueryData(["vault-config"], next);
      const nextPass =
        variables.passphrase === null
          ? DEFAULT_VAULT_PASSPHRASE
          : typeof variables.passphrase === "string" &&
              variables.passphrase.trim().length > 0
            ? variables.passphrase.trim()
            : undefined;
      useVaultStore.getState().syncMeta(next.meta, nextPass);
      if (useVaultStore.getState().unlocked) {
        void useVaultStore.getState().refresh();
      }
    },
    onError: (err) => {
      const msg =
        err instanceof ApiClientError ? err.message : t("settings.failed");
      setFeedback({ kind: "err", text: msg });
    },
  });

  const enabled = config?.enabled ?? true;
  const hasCustom = config?.hasCustomPassphrase ?? false;
  const linkCount = config?.linkCount ?? 0;

  function handleToggle() {
    setFeedback(null);
    saveMutation.mutate(
      { enabled: !enabled },
      {
        onSuccess: () => {
          setFeedback({ kind: "ok", text: t("settings.vault.saved") });
        },
      },
    );
  }

  function handleSave(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const trimmedName = groupName.trim();
    if (!trimmedName) {
      setFeedback({
        kind: "err",
        text: t("settings.vault.groupNameRequired"),
      });
      return;
    }

    const trimmedPass = passphrase.trim();
    const payload: VaultConfigPutInput = {
      groupName: trimmedName,
      ...(trimmedPass.length > 0 ? { passphrase: trimmedPass } : {}),
    };

    saveMutation.mutate(payload, {
      onSuccess: () => {
        setPassphrase("");
        setFeedback({ kind: "ok", text: t("settings.vault.saved") });
      },
    });
  }

  function handleResetPassphrase() {
    setFeedback(null);
    saveMutation.mutate(
      { passphrase: null },
      {
        onSuccess: () => {
          setPassphrase("");
          setFeedback({ kind: "ok", text: t("settings.vault.resetDone") });
        },
      },
    );
  }

  return (
    <section className="bs-settings-section" data-section="vault">
      <h3 className="bs-settings-section-title">{t("settings.vault")}</h3>

      {loadFailed ? (
        <p className="bs-settings-error" role="alert">
          {t("settings.failed")}
        </p>
      ) : (
        <>
          <div className="bs-settings-toggle">
            <span className="bs-settings-toggle-label" id={`${fieldId}-enable`}>
              {t("settings.vault.enable")}
            </span>
            <button
              type="button"
              className="bs-settings-switch"
              role="switch"
              aria-checked={enabled}
              aria-labelledby={`${fieldId}-enable`}
              disabled={saveMutation.isPending}
              onClick={handleToggle}
            />
          </div>

          <form className="bs-settings-form bs-vault-card" onSubmit={handleSave}>
            <div className="bs-vault-head">
              <span
                className="bs-vault-badge"
                data-configured={hasCustom ? "true" : "false"}
              >
                {hasCustom
                  ? t("settings.vault.statusCustom")
                  : t("settings.vault.statusDefault")}
              </span>
              <span className="bs-vault-badge">
                {t("settings.vault.linkCount", { n: linkCount })}
              </span>
            </div>

            <div className="bs-settings-field">
              <label htmlFor={`${fieldId}-name`}>
                {t("settings.vault.groupName")}
              </label>
              <input
                id={`${fieldId}-name`}
                type="text"
                autoComplete="off"
                maxLength={64}
                value={groupName}
                placeholder={t("settings.vault.groupNamePlaceholder")}
                onChange={(e) => {
                  setGroupName(e.target.value);
                  if (feedback) setFeedback(null);
                }}
              />
            </div>

            <div className="bs-settings-field">
              <label htmlFor={`${fieldId}-pass`}>
                {t("settings.vault.passphrase")}
              </label>
              <input
                id={`${fieldId}-pass`}
                type="password"
                autoComplete="new-password"
                maxLength={64}
                value={passphrase}
                placeholder={t("settings.vault.passphrasePlaceholder")}
                onChange={(e) => {
                  setPassphrase(e.target.value);
                  if (feedback) setFeedback(null);
                }}
              />
            </div>

            <div className="bs-settings-form-actions">
              <button
                type="submit"
                className="bs-settings-btn bs-settings-btn-primary"
                disabled={saveMutation.isPending}
              >
                {t("settings.vault.save")}
              </button>

              {hasCustom ? (
                <button
                  type="button"
                  className="bs-settings-btn bs-settings-btn-danger"
                  disabled={saveMutation.isPending}
                  onClick={handleResetPassphrase}
                >
                  {t("settings.vault.resetPassphrase")}
                </button>
              ) : null}
            </div>

            {feedback ? (
              <p
                className={
                  feedback.kind === "ok" ? "bs-data-success" : "bs-settings-error"
                }
                role={feedback.kind === "err" ? "alert" : "status"}
              >
                {feedback.text}
              </p>
            ) : null}

            <p className="bs-settings-hint">{t("settings.vault.hint")}</p>
          </form>
        </>
      )}
    </section>
  );
}
