/**
 * Weather API & provider configuration section inside SettingsPanel.
 * Defaults to Caiyun Weather (recommended) and lets admins switch between
 * Caiyun, QWeather, OpenWeather, and Open-Meteo (no-key fallback).
 */

import { useEffect, useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import type {
  WeatherConfigPutInput,
  WeatherConfigResponse,
  WeatherProvider,
  WeatherSecretSource,
} from "@beacon/shared";

import { apiClient, ApiClientError } from "../../api/client";
import { useT, type CopyKey } from "../../copy";
import { LUCIDE_STROKE_WIDTH } from "../../lib/lucide";
import { setPreferredWeatherProvider } from "../weather/weather-prefs";

interface ProviderMeta {
  id: WeatherProvider;
  nameKey: CopyKey;
  descKey: CopyKey;
  keyLabelKey?: CopyKey;
  keyPlaceholderKey?: CopyKey;
  docsUrl: string;
  recommended?: boolean;
  needsKey: boolean;
}

const PROVIDERS: readonly ProviderMeta[] = [
  {
    id: "caiyun",
    nameKey: "settings.weather.caiyun.name",
    descKey: "settings.weather.caiyun.desc",
    keyLabelKey: "settings.weather.caiyun.keyLabel",
    keyPlaceholderKey: "settings.weather.caiyun.keyPlaceholder",
    docsUrl: "https://dashboard.caiyunapp.com/",
    recommended: true,
    needsKey: true,
  },
  {
    id: "qweather",
    nameKey: "settings.weather.qweather.name",
    descKey: "settings.weather.qweather.desc",
    keyLabelKey: "settings.weather.qweather.keyLabel",
    keyPlaceholderKey: "settings.weather.qweather.keyPlaceholder",
    docsUrl: "https://console.qweather.com/",
    needsKey: true,
  },
  {
    id: "openweather",
    nameKey: "settings.weather.openweather.name",
    descKey: "settings.weather.openweather.desc",
    keyLabelKey: "settings.weather.openweather.keyLabel",
    keyPlaceholderKey: "settings.weather.openweather.keyPlaceholder",
    docsUrl: "https://home.openweathermap.org/api_keys",
    needsKey: true,
  },
  {
    id: "open-meteo",
    nameKey: "settings.weather.openMeteo.name",
    descKey: "settings.weather.openMeteo.desc",
    docsUrl: "https://open-meteo.com/",
    needsKey: false,
  },
];

function statusKeyFor(source: WeatherSecretSource): CopyKey {
  if (source === "settings") return "settings.weather.status.settings";
  if (source === "env") return "settings.weather.status.env";
  return "settings.weather.status.none";
}

export function WeatherSettingsSection() {
  const t = useT();
  const qc = useQueryClient();
  const fieldId = useId();

  // Default selected tab in Settings is Caiyun Weather (default recommended).
  const [selected, setSelected] = useState<WeatherProvider>("caiyun");
  const [initializedTab, setInitializedTab] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [qweatherHost, setQweatherHost] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const { data: config, isError: loadFailed } = useQuery({
    queryKey: ["weather-config"],
    queryFn: ({ signal }) =>
      apiClient.get<WeatherConfigResponse>("/api/weather/config", { signal }),
    staleTime: 30_000,
    retry: 1,
  });

  // Sync QWeather host and initial active tab once config loads.
  useEffect(() => {
    if (!config) return;
    setQweatherHost(config.qweather.host === "devapi.qweather.com" ? "" : config.qweather.host);
    if (!initializedTab) {
      setInitializedTab(true);
      // Keep Caiyun selected by default until another keyed provider is explicitly active.
      if (config.defaultProvider !== "open-meteo") {
        setSelected(config.defaultProvider);
      }
    }
  }, [config, initializedTab]);

  const saveMutation = useMutation({
    mutationFn: (payload: WeatherConfigPutInput) =>
      apiClient.put<WeatherConfigResponse>("/api/weather/config", payload),
    onSuccess: (next) => {
      qc.setQueryData(["weather-config"], next);
      qc.invalidateQueries({ queryKey: ["weather-providers"] });
      qc.invalidateQueries({ queryKey: ["weather"] });
      setPreferredWeatherProvider(next.defaultProvider, false);
    },
    onError: (err) => {
      const msg =
        err instanceof ApiClientError ? err.message : t("settings.failed");
      setFeedback({ kind: "err", text: msg });
    },
  });

  const meta = PROVIDERS.find((p) => p.id === selected) ?? PROVIDERS[0]!;
  const providerStatus =
    selected === "caiyun"
      ? config?.caiyun
      : selected === "qweather"
        ? config?.qweather
        : selected === "openweather"
          ? config?.openweather
          : null;

  const isConfigured =
    !meta.needsKey || Boolean(providerStatus?.configured);
  const isActiveDefault = config?.defaultProvider === selected;

  function selectProviderTab(id: WeatherProvider) {
    setSelected(id);
    setKeyInput("");
    setFeedback(null);
  }

  function handleSaveKey(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const trimmedKey = keyInput.trim();
    const trimmedHost = qweatherHost.trim();

    if (selected === "open-meteo") {
      saveMutation.mutate(
        { defaultProvider: "open-meteo" },
        {
          onSuccess: () => {
            setFeedback({ kind: "ok", text: t("settings.weather.saved") });
          },
        },
      );
      return;
    }

    if (!trimmedKey && !isConfigured) {
      setFeedback({ kind: "err", text: t("settings.weather.keyRequired") });
      return;
    }

    const payload: WeatherConfigPutInput = { defaultProvider: selected };
    if (selected === "caiyun" && trimmedKey) {
      payload.caiyunToken = trimmedKey;
    } else if (selected === "qweather") {
      if (trimmedKey) payload.qweatherKey = trimmedKey;
      payload.qweatherHost = trimmedHost;
    } else if (selected === "openweather" && trimmedKey) {
      payload.openWeatherKey = trimmedKey;
    }

    saveMutation.mutate(payload, {
      onSuccess: () => {
        setKeyInput("");
        setFeedback({ kind: "ok", text: t("settings.weather.saved") });
      },
    });
  }

  function handleClearKey() {
    setFeedback(null);
    const payload: WeatherConfigPutInput =
      selected === "caiyun"
        ? { caiyunToken: null }
        : selected === "qweather"
          ? { qweatherKey: null, qweatherHost: null }
          : { openWeatherKey: null };

    saveMutation.mutate(payload, {
      onSuccess: () => {
        setKeyInput("");
        if (selected === "qweather") setQweatherHost("");
        setFeedback({ kind: "ok", text: t("settings.weather.cleared") });
      },
    });
  }

  return (
    <section className="bs-settings-section" data-section="weather">
      <h3 className="bs-settings-section-title">{t("settings.weather")}</h3>

      {loadFailed ? (
        <p className="bs-settings-error" role="alert">
          {t("settings.failed")}
        </p>
      ) : (
        <>
          <div
            className="bs-settings-row"
            role="group"
            aria-label={t("settings.weather.provider")}
          >
            {PROVIDERS.map((p) => {
              const active = selected === p.id;
              const isSiteDefault = config?.defaultProvider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  className="bs-settings-choice"
                  data-provider={p.id}
                  data-active={active ? "true" : undefined}
                  aria-pressed={active}
                  onClick={() => selectProviderTab(p.id)}
                >
                  {t(p.nameKey)}
                  {isSiteDefault
                    ? ` · ${t("settings.weather.activeTag")}`
                    : p.recommended
                      ? ` · ${t("settings.weather.defaultTag")}`
                      : ""}
                </button>
              );
            })}
          </div>

          <form className="bs-settings-form bs-weather-card" onSubmit={handleSaveKey}>
            <div className="bs-weather-card-head">
              <span className="bs-weather-card-name">{t(meta.nameKey)}</span>
              <span
                className="bs-weather-badge"
                data-configured={isConfigured ? "true" : "false"}
              >
                {meta.needsKey
                  ? t(statusKeyFor(providerStatus?.source ?? "none"))
                  : t("settings.weather.status.free")}
              </span>
              <a
                className="bs-weather-link"
                href={meta.docsUrl}
                target="_blank"
                rel="noreferrer"
              >
                <span>{t("settings.weather.applyKey")}</span>
                <ExternalLink size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
              </a>
            </div>

            <p className="bs-settings-hint">{t(meta.descKey)}</p>

            {meta.needsKey && meta.keyLabelKey && meta.keyPlaceholderKey ? (
              <div className="bs-settings-field">
                <label htmlFor={`${fieldId}-key`}>{t(meta.keyLabelKey)}</label>
                <input
                  id={`${fieldId}-key`}
                  type="password"
                  autoComplete="off"
                  value={keyInput}
                  placeholder={t(meta.keyPlaceholderKey)}
                  onChange={(e) => {
                    setKeyInput(e.target.value);
                    if (feedback) setFeedback(null);
                  }}
                />
              </div>
            ) : null}

            {selected === "qweather" ? (
              <div className="bs-settings-field">
                <label htmlFor={`${fieldId}-qhost`}>
                  {t("settings.weather.qweather.hostLabel")}
                </label>
                <input
                  id={`${fieldId}-qhost`}
                  type="text"
                  autoComplete="off"
                  value={qweatherHost}
                  placeholder={t("settings.weather.qweather.hostPlaceholder")}
                  onChange={(e) => {
                    setQweatherHost(e.target.value);
                    if (feedback) setFeedback(null);
                  }}
                />
              </div>
            ) : null}

            <div className="bs-settings-form-actions">
              <button
                type="submit"
                className="bs-settings-btn bs-settings-btn-primary"
                disabled={saveMutation.isPending}
              >
                {meta.needsKey && (!isConfigured || keyInput.trim().length > 0)
                  ? t("settings.weather.saveAndUse")
                  : isActiveDefault
                    ? t("settings.weather.saveAndUse")
                    : t("settings.weather.useProvider")}
              </button>

              {meta.needsKey && providerStatus?.source === "settings" ? (
                <button
                  type="button"
                  className="bs-settings-btn bs-settings-btn-danger"
                  disabled={saveMutation.isPending}
                  onClick={handleClearKey}
                >
                  {t("settings.weather.clearKey")}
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

            <p className="bs-settings-hint">{t("settings.weather.securityNote")}</p>
          </form>
        </>
      )}
    </section>
  );
}
