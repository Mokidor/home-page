import { FolderPlus, LayoutGrid } from "lucide-react";

import { useT, type CopyKey } from "../../copy";
import { LUCIDE_STROKE_WIDTH } from "../../lib/lucide";
import { HP_CLASS } from "../../theme/contract";

/** Programmatic noise texture — SVG feTurbulence data-URI (design.md §6.5). */
export const EMPTY_STATE_NOISE_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.04'/%3E%3C/svg%3E";

export interface EmptyStateProps {
  /** True when the session is an authenticated admin (bootstrap.authenticated). */
  isAdmin?: boolean;
  /** Whether the active page already has one or more groups. */
  hasGroups?: boolean;
  /** Optional handler for the admin "create group" control. */
  onCreateGroup?: () => void;
  /** Guide copy; defaults to a plain-text prompt (no emoji / decorative symbols). */
  message?: string;
}

/**
 * Canonical zh copy for the three empty-state situations. Kept exported for
 * tests / callers; the component itself renders via `useT()` so the copy
 * follows the active locale (`empty.*` zh values match these exactly).
 */

/** No groups yet — guide toward creating a group first. */
export const EMPTY_MESSAGE_NO_GROUPS =
  "此页面暂无链接。新建一个分组，添加你的第一个书签。";

/**
 * Groups exist but no links — point admins at the group + control.
 * Plain text only (no emoji / decorative unicode). Requirement 22.4.
 */
export const EMPTY_MESSAGE_HAS_GROUPS_ADMIN =
  "暂无链接。使用分组上的 + 按钮添加链接。";

/** Groups exist, guest/read-only — no action affordance. */
export const EMPTY_MESSAGE_HAS_GROUPS_GUEST =
  "这些分组中暂无链接。";

/** Copy key for the empty-state situation (pure). */
export function emptyMessageKey(hasGroups: boolean, isAdmin: boolean): CopyKey {
  if (!hasGroups) return "empty.noGroups";
  return isAdmin ? "empty.hasGroupsAdmin" : "empty.hasGroupsGuest";
}

/**
 * Programmatic empty state — CSS gradients, inline SVG noise, Lucide only.
 * Zero external image requests (Requirements 22.1–22.4, 30.4).
 *
 * When hasGroups is true, create-group stays hidden; copy steers admins
 * to the group + "Add link" control instead of a second create-group CTA.
 */
export function EmptyState({
  isAdmin = false,
  hasGroups = false,
  onCreateGroup,
  message,
}: EmptyStateProps) {
  const t = useT();
  const showCreateGroup = isAdmin && !hasGroups;
  const resolvedMessage =
    message ?? t(emptyMessageKey(hasGroups, isAdmin));

  return (
    <div
      className={HP_CLASS.emptyState}
      role="status"
      data-empty="true"
      data-has-groups={hasGroups ? "true" : "false"}
      data-admin={isAdmin ? "true" : "false"}
    >
      <div
        className="hp-empty-state-art"
        aria-hidden="true"
        style={{
          backgroundImage: [
            `url("${EMPTY_STATE_NOISE_SVG}")`,
            "radial-gradient(circle at 30% 35%, color-mix(in srgb, var(--hp-accent) 18%, transparent), transparent 55%)",
            "radial-gradient(circle at 70% 65%, color-mix(in srgb, var(--hp-accent) 10%, transparent), transparent 50%)",
            "linear-gradient(color-mix(in srgb, var(--hp-text) 6%, transparent) 1px, transparent 1px)",
            "linear-gradient(90deg, color-mix(in srgb, var(--hp-text) 6%, transparent) 1px, transparent 1px)",
          ].join(", "),
          backgroundSize: "auto, auto, auto, 24px 24px, 24px 24px",
        }}
      >
        <LayoutGrid
          className="hp-empty-state-glyph"
          size={24}
          strokeWidth={LUCIDE_STROKE_WIDTH}
          aria-hidden="true"
        />
      </div>
      <p className="hp-empty-state-message">{resolvedMessage}</p>
      {showCreateGroup ? (
        <button
          type="button"
          className="hp-empty-state-action"
          aria-label={t("empty.createGroup")}
          onClick={onCreateGroup}
        >
          <FolderPlus
            size={16}
            strokeWidth={LUCIDE_STROKE_WIDTH}
            aria-hidden="true"
          />
          <span>{t("empty.createGroup")}</span>
        </button>
      ) : null}
    </div>
  );
}
