/**
 * Preset registry (design.md §4.7).
 * Registers Aperture (full CSS) and Signal/Ledger placeholders.
 * Requirements: 24.8
 */

import type { ThemePreset, ThemePresetId } from "../types";
import { apertureCss } from "./apertureCss";
import { ledgerCss } from "./ledgerCss";
import { signalCss } from "./signalCss";

export class PresetRegistry {
  private readonly presets = new Map<string, ThemePreset>();

  register(preset: ThemePreset): void {
    this.presets.set(preset.id, preset);
  }

  get(id: string): ThemePreset {
    const p = this.presets.get(id);
    if (!p) {
      throw new Error(`未注册的预设: ${id}`);
    }
    return p;
  }

  has(id: string): boolean {
    return this.presets.has(id);
  }

  list(): ThemePreset[] {
    return [...this.presets.values()];
  }
}

export const registry = new PresetRegistry();

const aperturePreset: ThemePreset = {
  id: "aperture",
  label: "Aperture",
  variants: ["dark", "light"],
  css: apertureCss,
};

const signalPreset: ThemePreset = {
  id: "signal",
  label: "Signal",
  variants: ["dark", "light"],
  css: signalCss,
};

const ledgerPreset: ThemePreset = {
  id: "ledger",
  label: "Ledger",
  variants: ["dark", "light"],
  css: ledgerCss,
};

registry.register(aperturePreset);
registry.register(signalPreset);
registry.register(ledgerPreset);

/** Convenience: list of registered preset ids in registration order. */
export function listPresetIds(): ThemePresetId[] {
  return registry.list().map((p) => p.id);
}
