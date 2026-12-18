import { useEffect, useId, useRef, useState } from "react";
import { RotateCcw, SlidersHorizontal, Sparkles } from "lucide-react";

import { useT } from "../../copy";
import {
  CARD_SCALE_MAX,
  CARD_SCALE_MIN,
  CARD_SCALE_PRESETS,
  CARD_SCALE_STEP,
  DEFAULT_CARD_SCALE,
  useCardScaleController,
} from "../../hooks/useCardScale";
import { useShowcaseEnabledController } from "../../hooks/useShowcaseEnabled";
import { LUCIDE_STROKE_WIDTH } from "../../lib/lucide";

/**
 * Compact footer switch to enable or disable the 360-degree hover flip showcase.
 */
export function CardShowcaseToggle() {
  const t = useT();
  const { enabled, toggle } = useShowcaseEnabledController();

  return (
    <button
      type="button"
      className="hp-showcase-toggle"
      role="switch"
      aria-checked={enabled}
      aria-label={t("cardShowcase.toggle")}
      title={t("cardShowcase.toggle")}
      data-active={enabled ? "true" : "false"}
      onClick={toggle}
    >
      <Sparkles size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
      <span>{t("cardShowcase.toggle")}</span>
      <span className="hp-showcase-toggle-state">
        {t(enabled ? "cardShowcase.on" : "cardShowcase.off")}
      </span>
    </button>
  );
}

/**
 * Compact footer trigger + floating glass popover for live card size adjustment.
 * Works immediately for both guests (localStorage) and admins (persisted via theme_tokens).
 */
export function CardSizeControl() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const sliderId = useId();
  const { scale, percent, setScale, resetScale } = useCardScaleController();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open]);

  return (
    <div className="hp-card-size-wrap" ref={wrapRef}>
      <button
        type="button"
        className="hp-card-size-trigger"
        aria-expanded={open}
        aria-label={t("cardSize.label")}
        data-active={open ? "true" : undefined}
        onClick={() => setOpen((prev) => !prev)}
      >
        <SlidersHorizontal size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
        <span>{t("cardSize.label")}</span>
        <span className="hp-card-size-pct">{percent}%</span>
      </button>

      {open ? (
        <div
          className="hp-card-size-popover"
          role="dialog"
          aria-label={t("cardSize.label")}
          data-testid="card-size-popover"
        >
          <div className="hp-card-size-head">
            <label htmlFor={sliderId} className="hp-card-size-title">
              {t("cardSize.label")}
            </label>
            <span className="hp-card-size-value">{percent}%</span>
            {scale !== DEFAULT_CARD_SCALE ? (
              <button
                type="button"
                className="hp-card-size-reset"
                aria-label={t("cardSize.reset")}
                title={t("cardSize.reset")}
                onClick={resetScale}
              >
                <RotateCcw size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <input
            id={sliderId}
            type="range"
            className="hp-card-size-slider"
            min={CARD_SCALE_MIN}
            max={CARD_SCALE_MAX}
            step={CARD_SCALE_STEP}
            value={scale}
            aria-label={t("cardSize.label")}
            onChange={(ev) => setScale(Number(ev.target.value), false)}
          />

          <div className="hp-card-size-presets" role="group" aria-label={t("cardSize.label")}>
            {CARD_SCALE_PRESETS.map((preset) => {
              const active = Math.abs(scale - preset.value) < 0.01;
              return (
                <button
                  key={preset.value}
                  type="button"
                  className="hp-card-size-chip"
                  data-active={active ? "true" : undefined}
                  aria-pressed={active}
                  onClick={() => setScale(preset.value, true)}
                >
                  {t(preset.labelKey)}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * SettingsPanel section variant using isolated `.bs-settings-*` styling.
 */
export function CardSizeSettingsSection() {
  const t = useT();
  const sliderId = useId();
  const switchLabelId = useId();
  const { scale, percent, setScale, resetScale } = useCardScaleController();
  const { enabled, toggle } = useShowcaseEnabledController();

  return (
    <section className="bs-settings-section" data-section="card_size">
      <div className="bs-settings-scale-head">
        <h3 className="bs-settings-section-title">{t("settings.cardSize")}</h3>
        <span className="bs-settings-scale-value">{percent}%</span>
      </div>
      <input
        id={sliderId}
        type="range"
        className="bs-settings-range"
        min={CARD_SCALE_MIN}
        max={CARD_SCALE_MAX}
        step={CARD_SCALE_STEP}
        value={scale}
        aria-label={t("settings.cardSize")}
        onChange={(ev) => setScale(Number(ev.target.value), false)}
      />
      <div className="bs-settings-row" role="group" aria-label={t("settings.cardSize")}>
        {CARD_SCALE_PRESETS.map((preset) => {
          const active = Math.abs(scale - preset.value) < 0.01;
          return (
            <button
              key={preset.value}
              type="button"
              className="bs-settings-choice"
              data-active={active ? "true" : undefined}
              aria-pressed={active}
              onClick={() => setScale(preset.value, true)}
            >
              {t(preset.labelKey)} {Math.round(preset.value * 100)}%
            </button>
          );
        })}
        {scale !== DEFAULT_CARD_SCALE ? (
          <button
            type="button"
            className="bs-settings-choice"
            onClick={resetScale}
          >
            {t("cardSize.reset")}
          </button>
        ) : null}
      </div>
      <div className="bs-settings-toggle">
        <span className="bs-settings-toggle-label" id={switchLabelId}>
          {t("settings.cardShowcase")}
        </span>
        <button
          type="button"
          className="bs-settings-switch"
          role="switch"
          aria-checked={enabled}
          aria-labelledby={switchLabelId}
          onClick={toggle}
        />
      </div>
    </section>
  );
}
