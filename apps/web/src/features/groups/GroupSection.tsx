import { lazy, Suspense, useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import type { Group, Link } from "@beacon/shared";
import { ChevronDown, ChevronRight, Pencil, Plus } from "lucide-react";

import { useUpdateGroupMutation } from "../../api/mutations";
import { useT } from "../../copy";
import { LUCIDE_STROKE_WIDTH } from "../../lib/lucide";
import { staggerIndexFor } from "../../lib/stagger";
import { LinkCard } from "../cards/LinkCard";
import { HP_CLASS } from "../../theme/contract";

// Edit-mode card grid (dnd-kit) loads only when this group is in link-reorder
// mode; the plain grid is the Suspense fallback so nothing shifts. Keeps all of
// @dnd-kit off the first-paint bundle (task 17.1 / perf).
const EditableCardGrid = lazy(() =>
  import("../edit/EditableCardGrid").then((m) => ({
    default: m.EditableCardGrid,
  })),
);

export interface GroupSectionProps {
  group: Group;
  links: readonly Link[];
  /**
   * Base stagger index for the first card in this section (page-global).
   * Only cards whose global index is below the cap animate (R17.8 / P45).
   */
  staggerBase?: number;
  /** When false, collapse toggle is local-only (no PATCH). Default true. */
  persistCollapse?: boolean;
  /** Admin edit mode: show handles and edit/add controls. */
  editMode?: boolean;
  onEditGroup?: (group: Group) => void;
  onAddLink?: (groupId: number) => void;
  onEditLink?: (link: Link) => void;
}

/** data-group value for a group record — id as decimal string, no transform (P51). */
export function groupDataAttr(groupId: number): string {
  return String(groupId);
}

/** Keep guest and standalone renders independent from the authenticated cache. */
export function GroupSection(props: GroupSectionProps) {
  const client = useContext(QueryClientContext);
  if (client && props.persistCollapse !== false) return <SyncedGroup {...props} />;
  return <LocalGroup {...props} />;
}

function SyncedGroup(props: GroupSectionProps) {
  // Share the same optimistic update and rollback path as the group editor.
  const update = useUpdateGroupMutation();
  return (
    <GroupBody
      {...props}
      collapsed={props.group.collapsed}
      pending={update.isPending}
      onToggle={() => update.mutate({ id: props.group.id, collapsed: !props.group.collapsed })}
    />
  );
}

function LocalGroup(props: GroupSectionProps) {
  const { id, collapsed } = props.group;
  const [closed, setClosed] = useState(collapsed);
  useEffect(() => setClosed(collapsed), [id, collapsed]);
  return (
    <GroupBody {...props} collapsed={closed} onToggle={() => setClosed((prev) => !prev)} />
  );
}

function GroupBody({
  group,
  links,
  staggerBase = 0,
  collapsed,
  pending,
  onToggle,
  editMode = false,
  onEditGroup,
  onAddLink,
  onEditLink,
}: GroupSectionProps & { collapsed: boolean; pending?: boolean; onToggle: () => void }) {
  const t = useT();

  const sortedLinks = links.slice().sort((a, b) => a.position - b.position);
  const dataGroup = groupDataAttr(group.id);

  // Build each card once so the plain grid and the (lazy) editable grid share
  // identical LinkCard wiring — the editable grid only re-parents these nodes
  // into SortableItem shells.
  const cards = sortedLinks.map((link, index) => {
    // Page-global index decides participation; past the cap the card gets no
    // entrance animation at all (Property 45).
    const staggerIndex = staggerIndexFor(staggerBase + index);
    return {
      link,
      node: (
        <LinkCard
          key={link.id}
          link={link}
          ordinal={index + 1}
          groupName={group.name}
          staggerIndex={staggerIndex ?? undefined}
          editMode={editMode}
          onEdit={
            onEditLink
              ? () => {
                  onEditLink(link);
                }
              : undefined
          }
        />
      ),
    };
  });

  const plainGrid = (
    <div className="hp-card-grid">{cards.map((c) => c.node)}</div>
  );

  // editMode here means link-reorder is active (PageRoute passes
  // `editMode && editDragTarget === "links"`), so this always renders inside
  // EditChrome's already-mounted MultiContainerDragSorter context.
  const grid = editMode ? (
    <Suspense fallback={plainGrid}>
      <EditableCardGrid groupId={group.id} cards={cards} />
    </Suspense>
  ) : (
    plainGrid
  );

  return (
    <section
      className={HP_CLASS.group}
      data-group={dataGroup}
      data-editing={editMode}
      data-collapsed={collapsed ? "true" : "false"}
      aria-labelledby={`hp-group-title-${group.id}`}
    >
      <header className="hp-group-header">
        <h2 id={`hp-group-title-${group.id}`} className={HP_CLASS.groupTitle}>
          <button
            type="button"
            className="hp-group-collapse"
            aria-expanded={!collapsed}
            aria-controls={`hp-group-panel-${group.id}`}
            aria-label={
              collapsed
                ? t("group.expand", { name: group.name })
                : t("group.collapse", { name: group.name })
            }
            disabled={pending}
            onClick={onToggle}
          >
            <span>{group.name}</span>
            {collapsed ? (
              <ChevronRight size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
            ) : (
              <ChevronDown size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
            )}
          </button>
        </h2>
        <span className="hp-group-rule" aria-hidden="true" />
        {editMode ? (
          <div className="hp-group-edit-actions" data-edit-controls="true">
            <button
              type="button"
              className="hp-btn hp-btn-icon"
              aria-label={t("group.edit", { name: group.name })}
              onClick={() => onEditGroup?.(group)}
            >
              <Pencil size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="hp-btn hp-btn-icon"
              aria-label={t("group.addLink", { name: group.name })}
              onClick={() => onAddLink?.(group.id)}
            >
              <Plus size={16} strokeWidth={LUCIDE_STROKE_WIDTH} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </header>

      <div
        id={`hp-group-panel-${group.id}`}
        className="hp-group-panel"
        hidden={collapsed}
        data-open={collapsed ? "false" : "true"}
      >
        {grid}
      </div>
    </section>
  );
}
