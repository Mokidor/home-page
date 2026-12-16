import { useEffect, useState } from "react";
import type { WallpaperConfig, WallpaperMode } from "@beacon/shared";

import { useUpdateSettingsMutation } from "../../api/mutations";
import { useT } from "../../copy";

const MODE_ORDER: WallpaperMode[] = [
  "beacon",
  "none",
  "solid",
  "gradient",
  "image-url",
  "bing-daily",
  "api-url",
];

/** Bing past-day picker options (idx 0 = today, up to 7 days back). */
const BING_INDEXES = [0, 1, 2, 3, 4, 5, 6, 7] as const;

interface WallpaperSectionProps {
  wallpaper: WallpaperConfig | null | undefined;
}

export function WallpaperSection({ wallpaper }: WallpaperSectionProps) {
  const updateSettings = useUpdateSettingsMutation();
  const t = useT();
  const current: WallpaperConfig = wallpaper ?? { mode: "beacon" };

  const modeLabels: Record<WallpaperMode, string> = {
    beacon: t("wallpaper.mode.beacon"),
    none: t("wallpaper.mode.none"),
    solid: t("wallpaper.mode.solid"),
    gradient: t("wallpaper.mode.gradient"),
    "image-url": t("wallpaper.mode.image"),
    "bing-daily": t("wallpaper.mode.bing") + " UHD",
    "api-url": t("wallpaper.mode.api"),
  };

  const [mode, setMode] = useState<WallpaperMode>(current.mode);
  const [color, setColor] = useState(current.color ?? "#0a0c10");
  const [color2, setColor2] = useState(current.color2 ?? "#0b3d36");
  const [angle, setAngle] = useState(current.angle ?? 135);
  const [imageUrl, setImageUrl] = useState(current.imageUrl ?? "");
  const [apiUrl, setApiUrl] = useState(current.apiUrl ?? "");
  const [bingIndex, setBingIndex] = useState(current.bingIndex ?? 0);
  const [refreshEveryHours, setRefreshEveryHours] = useState(
    current.refreshEveryHours ?? 24,
  );
  const [dim, setDim] = useState(current.dim ?? 0.35);
  const [ambient, setAmbient] = useState(current.ambient ?? true);
  const [saved, setSaved] = useState(false);

  // Sync local state when the wallpaper prop changes (e.g. after server refetch)
  useEffect(() => {
    const cfg = wallpaper ?? { mode: "beacon" as WallpaperMode };
    setMode(cfg.mode);
    setColor(cfg.color ?? "#0a0c10");
    setColor2(cfg.color2 ?? "#0b3d36");
    setAngle(cfg.angle ?? 135);
    setImageUrl(cfg.imageUrl ?? "");
    setApiUrl(cfg.apiUrl ?? "");
    setBingIndex(cfg.bingIndex ?? 0);
    setRefreshEveryHours(cfg.refreshEveryHours ?? 24);
    setDim(cfg.dim ?? 0.35);
    setAmbient(cfg.ambient ?? true);
  }, [wallpaper]);

  function buildConfig(): WallpaperConfig {
    const base: WallpaperConfig = { mode, ambient };
    if (mode === "solid") {
      base.color = color;
    } else if (mode === "gradient") {
      base.color = color;
      base.color2 = color2;
      base.angle = angle;
    } else if (mode === "image-url") {
      base.imageUrl = imageUrl;
      base.dim = dim;
    } else if (mode === "bing-daily") {
      base.bingIndex = bingIndex;
      base.dim = dim;
    } else if (mode === "api-url") {
      base.apiUrl = apiUrl;
      base.refreshEveryHours = refreshEveryHours;
      base.dim = dim;
    }
    return base;
  }

  function handleSave() {
    const config = buildConfig();
    setSaved(false);
    updateSettings.mutate(
      { wallpaper: config },
      { onSuccess: () => setSaved(true) },
    );
  }

  return (
    <section className="bs-settings-section" data-section="wallpaper" data-testid="wallpaper-section">
      <h3 className="bs-settings-section-title">{t("wallpaper.title")}</h3>

      <div className="bs-wallpaper-modes">
        {MODE_ORDER.map((m) => (
          <button
            key={m}
            type="button"
            className={`bs-wallpaper-chip${mode === m ? " active" : ""}`}
            data-mode={m}
            onClick={() => setMode(m)}
          >
            {modeLabels[m]}
          </button>
        ))}
      </div>

      {mode === "solid" && (
        <div className="bs-wallpaper-controls">
          <label className="bs-wallpaper-label">
            {t("wallpaper.color")}
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </label>
        </div>
      )}

      {mode === "gradient" && (
        <div className="bs-wallpaper-controls">
          <label className="bs-wallpaper-label">
            {t("wallpaper.colorStart")}
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
            />
          </label>
          <label className="bs-wallpaper-label">
            {t("wallpaper.colorEnd")}
            <input
              type="color"
              value={color2}
              onChange={(e) => setColor2(e.target.value)}
            />
          </label>
          <label className="bs-wallpaper-label">
            {t("wallpaper.angle", { angle })}
            <input
              type="range"
              min={0}
              max={360}
              value={angle}
              onChange={(e) => setAngle(Number(e.target.value))}
            />
          </label>
        </div>
      )}

      {mode === "image-url" && (
        <div className="bs-wallpaper-controls">
          <label className="bs-wallpaper-label bs-wallpaper-url">
            {t("wallpaper.imageUrl")}
            <input
              type="url"
              value={imageUrl}
              placeholder="https://example.com/wallpaper.webp"
              onChange={(e) => setImageUrl(e.target.value)}
            />
          </label>
          <label className="bs-wallpaper-label">
            {t("wallpaper.dim", { dim: dim.toFixed(2) })}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={dim}
              onChange={(e) => setDim(Number(e.target.value))}
            />
          </label>
          <p className="bs-wallpaper-notice" data-testid="wallpaper-privacy-notice">
            {t("wallpaper.privacyImage")}
          </p>
        </div>
      )}

      {mode === "bing-daily" && (
        <div className="bs-wallpaper-controls">
          <label className="bs-wallpaper-label">
            {t("wallpaper.bingIndex")}
            <select
              value={bingIndex}
              onChange={(e) => setBingIndex(Number(e.target.value))}
            >
              {BING_INDEXES.map((i) => (
                <option key={i} value={i}>
                  {i === 0
                    ? t("wallpaper.bingToday")
                    : t("wallpaper.bingDaysAgo", { n: i })}
                </option>
              ))}
            </select>
          </label>
          <label className="bs-wallpaper-label">
            {t("wallpaper.dim", { dim: dim.toFixed(2) })}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={dim}
              onChange={(e) => setDim(Number(e.target.value))}
            />
          </label>
          <p className="bs-wallpaper-notice" data-testid="wallpaper-remote-notice">
            {t("wallpaper.privacyBing")}
          </p>
        </div>
      )}

      {mode === "api-url" && (
        <div className="bs-wallpaper-controls">
          <label className="bs-wallpaper-label bs-wallpaper-url">
            {t("wallpaper.apiUrl")}
            <input
              type="url"
              value={apiUrl}
              placeholder="https://example.com/wallpaper-api"
              onChange={(e) => setApiUrl(e.target.value)}
            />
          </label>
          <label className="bs-wallpaper-label">
            {t("wallpaper.refreshHours")}
            <input
              type="number"
              min={1}
              max={168}
              value={refreshEveryHours}
              onChange={(e) => setRefreshEveryHours(Number(e.target.value))}
            />
          </label>
          <label className="bs-wallpaper-label">
            {t("wallpaper.dim", { dim: dim.toFixed(2) })}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={dim}
              onChange={(e) => setDim(Number(e.target.value))}
            />
          </label>
          <p className="bs-wallpaper-notice" data-testid="wallpaper-remote-notice">
            {t("wallpaper.apiHelp")} {t("wallpaper.privacyApi")}
          </p>
        </div>
      )}

      <label className="bs-wallpaper-ambient">
        <input
          type="checkbox"
          checked={ambient}
          onChange={(e) => setAmbient(e.target.checked)}
        />
        {t("wallpaper.ambient")}
      </label>

      <div className="bs-settings-actions">
        <button
          type="button"
          className="bs-settings-btn bs-settings-btn-primary"
          onClick={handleSave}
          disabled={updateSettings.isPending}
        >
          {updateSettings.isPending ? t("wallpaper.saving") : t("wallpaper.save")}
        </button>
      </div>

      {updateSettings.isError && (
        <p className="bs-settings-error" role="alert">
          {t("wallpaper.saveFailed")}
        </p>
      )}
      {saved && !updateSettings.isError && (
        <p className="bs-data-success" role="status">
          {t("wallpaper.saved")}
        </p>
      )}
    </section>
  );
}
