import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { Engine } from "@beacon/shared";
import { ArrowRight, ChevronDown, Search } from "lucide-react";

import { lucideIconProps } from "../../lib/lucide";
import { useBootstrapQuery } from "../../api/queries";
import { useT } from "../../copy";
import { useUiStore } from "../../hooks/useUiStore";
import { buildSearchUrl, parseBang } from "./bang";
import { preloadEngineIcons } from "./engine-icon-preload";
import { EngineIcon, EngineSwitcher } from "./EngineSwitcher";
import {
  nextEngineId,
  resolveEngineId,
  writeStoredEngineId,
} from "./engine-storage";
import { useVaultStore } from "../vault/vault-store";

const SEARCH_ICON_SIZE = 24;

export interface SearchFieldProps {
  /** Optional engines override (defaults to bootstrap list). */
  engines?: readonly Engine[];
}

function sortEngines(engines: readonly Engine[]): Engine[] {
  return engines.slice().sort((a, b) => a.position - b.position);
}

/**
 * Golden-ratio search field with multi-engine switcher + bang parse
 * (Requirements 18.1–18.10).
 */
export function SearchField({ engines: enginesProp }: SearchFieldProps) {
  const { data } = useBootstrapQuery();
  const selectedEngineId = useUiStore((s) => s.selectedEngineId);
  const setSelectedEngineId = useUiStore((s) => s.setSelectedEngineId);
  const t = useT();

  const engines = useMemo(
    () => sortEngines(enginesProp ?? data?.engines ?? []),
    [enginesProp, data?.engines]
  );

  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [switching, setSwitching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Load non-secret hidden-vault passphrase digest once bootstrap succeeds so
  // passphrase submits are recognized synchronously without delaying searches.
  useEffect(() => {
    if (data) void useVaultStore.getState().loadMeta();
  }, [data]);

  // Warm every engine's icon once the list is known, so switching engines swaps
  // the search-field icon instantly instead of waiting on the fallback chain.
  useEffect(() => {
    preloadEngineIcons(engines, SEARCH_ICON_SIZE);
  }, [engines]);

  // Hydrate selected engine from store / localStorage / default once engines load.
  useEffect(() => {
    if (engines.length === 0) return;
    const resolved = resolveEngineId(engines, selectedEngineId);
    if (resolved != null && resolved !== selectedEngineId) {
      setSelectedEngineId(resolved);
    }
  }, [engines, selectedEngineId, setSelectedEngineId]);

  const currentEngine =
    engines.find((e) => e.id === selectedEngineId) ?? engines[0] ?? null;

  const setShellSearchFocused = useCallback((value: boolean) => {
    const shell = document.querySelector(".hp-shell");
    if (shell instanceof HTMLElement) {
      if (value) shell.setAttribute("data-search-focused", "true");
      else shell.removeAttribute("data-search-focused");
    }
  }, []);

  useEffect(() => {
    setShellSearchFocused(focused);
    return () => setShellSearchFocused(false);
  }, [focused, setShellSearchFocused]);

  const selectEngine = useCallback(
    (id: number) => {
      setSelectedEngineId(id);
    },
    [setSelectedEngineId]
  );

  const runSearch = useCallback(
    (text: string, newTab: boolean) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      // Secret passphrase opens the hidden group without triggering any search.
      const vault = useVaultStore.getState();
      if (vault.matchesPassphrase(trimmed)) {
        setQuery("");
        setSwitching(false);
        inputRef.current?.blur();
        void vault.unlock(trimmed);
        return;
      }

      if (!currentEngine || engines.length === 0) return;

      const { engine, query: q } = parseBang(trimmed, engines, currentEngine);
      const url = buildSearchUrl(engine.urlTemplate, q);

      writeStoredEngineId(engine.id);
      if (engine.id !== selectedEngineId) {
        setSelectedEngineId(engine.id);
      }

      if (newTab) {
        window.open(url, "_blank", "noopener,noreferrer");
      } else {
        window.location.assign(url);
      }
    },
    [currentEngine, engines, selectedEngineId, setSelectedEngineId]
  );

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Tab" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && engines.length > 1) {
      e.preventDefault();
      const next = nextEngineId(engines, selectedEngineId);
      if (next != null) selectEngine(next);
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      const newTab = e.ctrlKey || e.metaKey;
      runSearch(query, newTab);
    }
  };

  return (
    <div className="hp-search-region" role="search"
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setSwitching(false); }}
      onKeyDown={e => {
        if (switching && e.key === "Escape") {
          e.stopPropagation();
          setSwitching(false);
          triggerRef.current?.focus();
        }
      }}>
      <div
        className="hp-search"
        data-focused={focused ? "true" : undefined}
      >
        {currentEngine ? (
          <button type="button" className="hp-engine-trigger" ref={triggerRef}
            aria-label={`${t("home.engines")} · ${currentEngine.name}`} aria-haspopup="listbox"
            aria-expanded={switching} onClick={() => setSwitching(!switching)}>
            <EngineIcon engine={currentEngine} size={SEARCH_ICON_SIZE} />
            <span>{currentEngine.name}</span>
            <ChevronDown {...lucideIconProps(16)} aria-hidden />
          </button>
        ) : <Search {...lucideIconProps(20)} aria-hidden />}
        <label className="hp-search-field">
          <input
            ref={inputRef}
            type="search"
            className="hp-search-input"
            name="q"
            autoComplete="off"
            spellCheck={false}
            placeholder={t("home.search")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => { setSwitching(false); setFocused(true); }}
            onBlur={() => setFocused(false)}
            aria-label={t("search.placeholder")}
          />
        </label>
        {!focused && !query && <kbd aria-hidden="true">/</kbd>}
        <button type="button" className="hp-search-submit" aria-label={t("search.placeholder")}
          onClick={() => query.trim() ? runSearch(query, false) : inputRef.current?.focus()}>
          <ArrowRight {...lucideIconProps(24)} aria-hidden />
        </button>
      </div>
      <div className="hp-engine-menu" hidden={!switching}>
        <EngineSwitcher engines={engines} selectedId={currentEngine?.id ?? null}
          onSelect={id => { selectEngine(id); setSwitching(false); inputRef.current?.focus(); }} />
      </div>
    </div>
  );
}
