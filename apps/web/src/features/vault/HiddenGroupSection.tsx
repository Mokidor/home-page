/**
 * Passphrase-unlocked hidden group spotlight section.
 * Lazy-loaded only after unlock so it adds zero bytes to first-paint JS/CSS.
 */

import { useContext, useEffect, useRef, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { EyeOff, Lock, Pencil, Plus } from "lucide-react";
import type { Link } from "@beacon/shared";

import { useT } from "../../copy";
import { LUCIDE_STROKE_WIDTH } from "../../lib/lucide";
import { LinkCard } from "../cards/LinkCard";
import { notifyDialogClose, notifyDialogOpen } from "../edit/EditModeToggle";
import { LinkForm } from "../edit/LinkForm";
import { useVaultStore } from "./vault-store";
import "./hidden-group.css";

export interface HiddenGroupSectionProps {
  authenticated: boolean;
  editMode: boolean;
}

type VaultPanelState =
  | { kind: "create" }
  | { kind: "edit"; link: Link }
  | null;

export function HiddenGroupSection({
  authenticated,
  editMode,
}: HiddenGroupSectionProps) {
  const t = useT();
  const qc = useContext(QueryClientContext);
  const group = useVaultStore((s) => s.group);
  const links = useVaultStore((s) => s.links);
  const loading = useVaultStore((s) => s.loading);
  const lock = useVaultStore((s) => s.lock);
  const refresh = useVaultStore((s) => s.refresh);

  const [managing, setManaging] = useState(false);
  const [panel, setPanel] = useState<VaultPanelState>(null);
  const sectionRef = useRef<HTMLElement>(null);

  // Bring the revealed hidden group into view once unlocked.
  useEffect(() => {
    if (!group) return;
    const node = sectionRef.current;
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [group?.id]);

  // Modal Escape handling matching EditChrome.
  useEffect(() => {
    if (!panel) {
      notifyDialogClose();
      return;
    }
    notifyDialogOpen();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "Esc") return;
      if (document.querySelector('[role="alertdialog"][aria-modal="true"]')) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      setPanel(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      notifyDialogClose();
    };
  }, [panel]);

  if (loading && !group) {
    return (
      <section className="hp-vault-panel" data-vault-panel="true" role="status">
        <p className="hp-vault-empty-text">{t("vault.loading")}</p>
      </section>
    );
  }

  if (!group) return null;

  const sortedLinks = links.slice().sort((a, b) => a.position - b.position);
  const cardsEditable = authenticated && (editMode || managing);

  const handleLinkSaved = () => {
    setPanel(null);
    void refresh();
    void qc?.invalidateQueries({ queryKey: ["vault-config"] });
  };

  return (
    <section
      ref={sectionRef}
      className="hp-vault-panel"
      data-vault-panel="true"
      aria-labelledby="hp-vault-title"
    >
      <header className="hp-vault-header">
        <div className="hp-vault-heading">
          <span className="hp-vault-icon" aria-hidden="true">
            <Lock size={16} strokeWidth={LUCIDE_STROKE_WIDTH} />
          </span>
          <h2 id="hp-vault-title" className="hp-vault-title">
            {group.name}
          </h2>
          <span className="hp-vault-badge">{t("vault.badge")}</span>
          <span className="hp-vault-count">
            {t("vault.count", { n: sortedLinks.length })}
          </span>
        </div>

        <div className="hp-vault-actions">
          {authenticated ? (
            <>
              <button
                type="button"
                className="hp-btn hp-vault-btn"
                aria-label={t("vault.addLink")}
                onClick={() => setPanel({ kind: "create" })}
              >
                <Plus size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
                <span>{t("vault.addLink")}</span>
              </button>
              {sortedLinks.length > 0 ? (
                <button
                  type="button"
                  className="hp-btn hp-vault-btn"
                  aria-label={managing ? t("vault.doneManage") : t("vault.manage")}
                  aria-pressed={managing}
                  onClick={() => setManaging((v) => !v)}
                >
                  <Pencil size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
                  <span>{managing ? t("vault.doneManage") : t("vault.manage")}</span>
                </button>
              ) : null}
            </>
          ) : null}
          <button
            type="button"
            className="hp-btn hp-vault-btn hp-vault-lock-btn"
            aria-label={t("vault.lock")}
            onClick={lock}
          >
            <EyeOff size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
            <span>{t("vault.lock")}</span>
          </button>
        </div>
      </header>

      {sortedLinks.length === 0 ? (
        <div className="hp-vault-empty">
          <p className="hp-vault-empty-text">
            {authenticated ? t("vault.emptyAdmin") : t("vault.emptyGuest")}
          </p>
          {authenticated ? (
            <button
              type="button"
              className="hp-btn hp-btn-primary hp-vault-btn"
              aria-label={t("vault.addLink")}
              onClick={() => setPanel({ kind: "create" })}
            >
              <Plus size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
              <span>{t("vault.addLink")}</span>
            </button>
          ) : null}
        </div>
      ) : (
        <div className="hp-card-grid">
          {sortedLinks.map((link, index) => (
            <LinkCard
              key={link.id}
              link={link}
              ordinal={index + 1}
              groupName={group.name}
              editMode={cardsEditable}
              onEdit={
                authenticated
                  ? () => {
                      setPanel({ kind: "edit", link });
                    }
                  : undefined
              }
            />
          ))}
        </div>
      )}

      {panel ? (
        <div className="hp-edit-panel-overlay" role="presentation">
          <div
            className="hp-edit-panel"
            role="dialog"
            aria-modal="true"
            aria-label={t("edit.panel.formAria")}
          >
            <LinkForm
              groupId={group.id}
              link={panel.kind === "edit" ? panel.link : undefined}
              onSuccess={handleLinkSaved}
              onCancel={() => setPanel(null)}
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default HiddenGroupSection;
