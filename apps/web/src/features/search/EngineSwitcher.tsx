import { useMemo, useState } from "react";
import type { Engine } from "@beacon/shared";

import { useT } from "../../copy";
import { LUCIDE_STROKE_WIDTH, type LucideSize } from "../../lib/lucide";
import { resolveLucideIcon } from "../cards/LinkCard";
import {
  ENGINE_ICON_SIZE,
  resolveEngineIcon,
} from "./engine-icon";

export interface EngineSwitcherProps {
  engines: readonly Engine[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}

/**
 * Remembers which favicon source actually loaded for a given engine, so a
 * remount (e.g. switching engines back and forth) starts from the working URL
 * instead of replaying the earlier failures. Without this, every switch visibly
 * waited on unreachable providers before the icon appeared.
 *
 * Module-level and bounded by the number of distinct engine URLs in a session.
 */
const resolvedSourceIndex = new Map<string, number>();

/** Test seam: clear the memo between cases. */
export function resetEngineIconCache(): void {
  resolvedSourceIndex.clear();
}

/**
 * Engine icon: bundled Lucide when the operator set one, otherwise the engine's
 * own favicon (fastest source first, then fallbacks), advancing on error and
 * finally rendering nothing so the caller's text/placeholder carries it.
 *
 * Exported because the search field shows the SELECTED engine's icon in place
 * of the generic magnifier; the chips themselves stay text-only.
 */
export function EngineIcon({
  engine,
  size = ENGINE_ICON_SIZE,
  className = "hp-engine-icon",
}: {
  engine: Pick<Engine, "icon" | "urlTemplate">;
  size?: LucideSize;
  className?: string;
}) {
  // Memoised: resolveEngineIcon rebuilds the sources array (and therefore a new
  // key string) on every render, which defeated the identity checks below.
  const { icon, sourceKey } = useMemo(() => {
    const resolved = resolveEngineIcon(engine, size);
    return {
      icon: resolved,
      sourceKey:
        resolved.kind === "image" ? resolved.sources.join("|") : resolved.kind,
    };
  }, [engine.icon, engine.urlTemplate, size]);

  // Start at the last known-good source for this engine (0 when unseen).
  const [sourceIndex, setSourceIndex] = useState(
    () => resolvedSourceIndex.get(sourceKey) ?? 0,
  );

  // A different engine (new source list) restarts from its own cached index.
  const [seenKey, setSeenKey] = useState(sourceKey);
  if (seenKey !== sourceKey) {
    setSeenKey(sourceKey);
    setSourceIndex(resolvedSourceIndex.get(sourceKey) ?? 0);
  }

  if (icon.kind === "lucide") {
    const Comp = resolveLucideIcon(icon.name);
    if (Comp) {
      return (
        <Comp
          className={className}
          size={size}
          strokeWidth={LUCIDE_STROKE_WIDTH}
          aria-hidden="true"
        />
      );
    }
  }

  if (icon.kind === "image" && sourceIndex < icon.sources.length) {
    return (
      <img
        className={className}
        src={icon.sources[sourceIndex]}
        alt=""
        aria-hidden="true"
        loading="eager"
        width={size}
        height={size}
        onLoad={() => resolvedSourceIndex.set(sourceKey, sourceIndex)}
        onError={() => setSourceIndex((i) => i + 1)}
      />
    );
  }

  return null;
}

/**
 * Capsule engine pills; highlights the current engine (Requirement 18.2).
 * Tab-cycle while the search field is focused is handled by SearchField.
 */
export function EngineSwitcher({
  engines,
  selectedId,
  onSelect,
}: EngineSwitcherProps) {
  const t = useT();
  if (engines.length === 0) {
    return null;
  }

  return (
    <div className="hp-engine-switcher" role="listbox" aria-label={t("search.engines")}>
      {engines.map((engine) => {
        const selected = engine.id === selectedId;
        return (
          <button
            key={engine.id}
            type="button"
            role="option"
            className="hp-engine"
            aria-selected={selected}
            data-active={selected ? "true" : undefined}
            tabIndex={0}
            onClick={() => onSelect(engine.id)}
          >
            <EngineIcon engine={engine} />
            <span className="hp-engine-name">{engine.name}</span>
          </button>
        );
      })}
    </div>
  );
}
