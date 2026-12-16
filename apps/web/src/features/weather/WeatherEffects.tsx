import type { WeatherKind } from "@beacon/shared";
import { useEffect, useRef } from "react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import "./weather-effects.css";

export interface WeatherEffectsProps {
  kind: WeatherKind;
  isDay: boolean;
  /** Continuous 0..1 control. Zero releases the canvas and all event handlers. */
  intensity?: number;
}

type ParticleKind = Exclude<WeatherKind, "cloudy" | "fog">;
type ParticleProps = { kind: ParticleKind; isDay: boolean; intensity: number };

export function WeatherEffects({ kind, isDay, intensity = 0.8 }: WeatherEffectsProps) {
  const strength = Math.min(1, Math.max(0, intensity));
  if (!strength) return null;

  return (
    <div
      className="hp-weather-effects"
      data-kind={kind}
      data-day={isDay}
      style={{ opacity: strength }}
      aria-hidden="true"
    >
      {kind !== "cloudy" && kind !== "fog" && (
        <Particles kind={kind} isDay={isDay} intensity={strength} />
      )}
    </div>
  );
}

interface Particle {
  x: number;
  y: number;
  depth: number;
  phase: number;
}

const TAU = Math.PI * 2;

// Density per million CSS pixels. Distant points move slowly, nearer ones
// travel farther between frames and leave longer, brighter traces.
const DENSITY = { clear: 135, rain: 155, storm: 240, snow: 105 } as const;

function Particles({ kind, isDay, intensity }: ParticleProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || reduced) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rain = kind === "rain" || kind === "storm";
    const storm = kind === "storm";
    const sky = kind === "clear";
    const frameInterval = 1000 / (sky ? 20 : 30);
    const density = DENSITY[kind] * Math.sqrt(intensity) * (sky && isDay ? 0.5 : 1);
    let particles: Particle[] = [];
    let width = 0;
    let height = 0;
    let frame: number | undefined;
    let previous = 0;
    let elapsed = 0;

    function resize() {
      if (!canvas || !ctx) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      if (!width || !height) return;
      // Limit backing-store work even on a full-screen, high-DPI monitor.
      const area = width * height;
      const scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2_100_000 / area));
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.lineCap = "round";
      ctx.strokeStyle = isDay ? "#e6f5ff" : "#c1ddff";
      ctx.fillStyle = sky && isDay ? "#ffe8a5" : "#edf6ff";
      const count = Math.ceil(Math.min(2, area / 1_000_000) * density);
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        depth: 0.18 + 0.82 * Math.random() ** 2,
        phase: Math.random() * TAU,
      }));
    }

    function paint(now: number) {
      if (!ctx) return;
      frame = requestAnimationFrame(paint);
      const delta = now - previous;
      if (previous && delta < frameInterval - 1) return;
      const dt = previous ? Math.min(delta / 1000, 0.08) : 0;
      previous = now;
      elapsed += dt;
      if (!width || !height) return;

      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        const z = p.depth;
        if (rain) {
          const fall = (320 + z * 620) * (storm ? 1.3 : 1);
          const slant = storm ? 0.34 + 0.05 * Math.sin(elapsed * 0.8) : 0.14;
          const length = fall * 0.022;
          p.y += dt * fall;
          p.x -= dt * fall * slant;
          ctx.globalAlpha = 0.12 + z * 0.34;
          ctx.lineWidth = 0.45 + z * 0.85;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + length * slant, p.y - length);
          ctx.stroke();
        } else {
          const flicker = Math.sin(elapsed * (0.75 + z) + p.phase);
          let radius: number;
          if (sky) {
            if (isDay) {
              p.x += dt * (3 + z * 8);
              p.y -= dt * (3 + flicker * 2);
            }
            // Fade before the horizon. Bright stars briefly show diffraction rays.
            ctx.globalAlpha = (0.48 + flicker * 0.42) * (1 - (p.y / height) ** 3);
            radius = (0.4 + z * 0.95) * (isDay ? 1.45 : 1);
            if (!isDay && z > 0.76 && flicker > 0.5) {
              const r = (flicker - 0.5) * 9;
              ctx.fillRect(p.x - r, p.y - 0.3, r * 2, 0.6);
              ctx.fillRect(p.x - 0.3, p.y - r, 0.6, r * 2);
            }
          } else {
            p.x += dt * (7 + 20 * z * flicker + 8 * Math.sin(elapsed / 5));
            p.y += dt * (15 + 55 * z);
            ctx.globalAlpha = 0.28 + 0.52 * z;
            radius = 0.5 + 2.2 * z;
          }
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius, 0, TAU);
          ctx.fill();
        }
        if (p.y > height + 28) {
          p.y = -4;
          p.x = Math.random() * width;
        } else if (p.y < -4) p.y = height;
        if (p.x < -12) p.x = width + 12;
        else if (p.x > width + 12) p.x = -12;
      }
    }

    function syncVisibility() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      previous = 0;
      frame = document.hidden ? undefined : requestAnimationFrame(paint);
    }

    resize();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);
    if (!observer) window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", syncVisibility);
    syncVisibility();
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, [kind, isDay, intensity, reduced]);

  return reduced ? null : <canvas ref={ref} />;
}
