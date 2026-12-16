/**
 * Edit-mode chrome composed into PageRoute (task 13 wiring).
 * Guest: renders nothing admin-only. Admin: toggle + forms + single DndContext.
 *
 * Drag targets are mutually exclusive (no nested DndContext):
 * - links  -> MultiContainerDragSorter
 * - groups -> GroupDragList (wired in PageRoute)
 * - pages  -> PageDragList (wired in PageTabs)
 */

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Group, Link, Page } from "@beacon/shared";

import {
  useUiStore,
  type EditDragTarget,
} from "../../hooks/useUiStore";
import { useT } from "../../copy";
import { notifyDialogClose, notifyDialogOpen } from "./EditModeToggle";
import { GroupForm } from "./GroupForm";
import { LinkForm } from "./LinkForm";
import { PageForm } from "./PageForm";

const DragModule = lazy(() =>
  import("./DragSorter").then((m) => ({
    default: m.MultiContainerDragSorter,
  })),
);

/** Placeholder while dnd chunk loads — never render SortableItem without context. */
function DragChunkFallback() {
  const t = useT();
  return (
    <div className="hp-drag-chunk-loading" role="status" aria-live="polite">
      {t("edit.drag.loading")}
    </div>
  );
}

export type EditPanel =
  | { kind: "page-create" }
  | { kind: "page-edit"; page: Page }
  | { kind: "group-create"; pageId: number }
  | { kind: "group-edit"; pageId: number; group: Group }
  | { kind: "link-create"; groupId: number }
  | { kind: "link-edit"; groupId: number; link: Link }
  | null;

export interface EditChromeProps {
  authenticated: boolean;
  activePage: Page | null;
  pageGroups: readonly Group[];
  linksByGroup: Map<number, Link[]>;
  /** Page body content (groups/cards). When editMode+links, wrapped in multi drag. */
  children: ReactNode;
}

const DRAG_TARGET_IDS: EditDragTarget[] = ["links", "groups", "pages"];

/**
 * Top-right edit toggle + modal forms + dynamic MultiContainerDragSorter (links only).
 */
export function EditChrome({
  authenticated,
  activePage,
  pageGroups,
  linksByGroup,
  children,
}: EditChromeProps) {
  const t = useT();
  const editMode = useUiStore((s) => s.editMode);
  const editDragTarget = useUiStore((s) => s.editDragTarget);
  const setEditDragTarget = useUiStore((s) => s.setEditDragTarget);
  const [panel, setPanel] = useState<EditPanel>(null);

  // Built in render (not module scope) so labels follow a locale switch.
  const dragTargetLabels: Record<EditDragTarget, string> = {
    links: t("edit.toolbar.sortLinks"),
    groups: t("edit.toolbar.sortGroups"),
    pages: t("edit.toolbar.sortPages"),
  };

  useEffect(() => {
    if (!editMode) setPanel(null);
  }, [editMode]);

  const openCreateGroup = useCallback(() => {
    if (!activePage) return;
    setPanel({ kind: "group-create", pageId: activePage.id });
  }, [activePage]);

  const openCreatePage = useCallback(() => {
    setPanel({ kind: "page-create" });
  }, []);

  const openCreateLink = useCallback((groupId: number) => {
    setPanel({ kind: "link-create", groupId });
  }, []);

  const openEditGroup = useCallback((group: Group) => {
    setPanel({ kind: "group-edit", pageId: group.pageId, group });
  }, []);

  const openEditLink = useCallback((link: Link) => {
    setPanel({ kind: "link-edit", groupId: link.groupId, link });
  }, []);

  const openEditPage = useCallback((page: Page) => {
    setPanel({ kind: "page-edit", page });
  }, []);

  const closePanel = useCallback(() => setPanel(null), []);

  // R20.7 / R06: panel is a dialog layer. Nested confirm uses stopImmediatePropagation
  // so this handler does not close the panel while the confirm is open.
  useEffect(() => {
    if (panel == null) {
      notifyDialogClose();
      return;
    }
    notifyDialogOpen();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "Esc") return;
      // Nested alertdialog open: ConfirmDialog owns Esc (stopImmediate).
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

  useEffect(() => {
    if (!authenticated) return;
    const onCreateGroup = () => openCreateGroup();
    const onCreatePage = () => openCreatePage();
    const onCreateLink = (e: Event) => {
      const id = (e as CustomEvent<{ groupId?: number }>).detail?.groupId;
      if (typeof id === "number") openCreateLink(id);
    };
    const onEditGroup = (e: Event) => {
      const g = (e as CustomEvent<{ group?: Group }>).detail?.group;
      if (g) openEditGroup(g);
    };
    const onEditLink = (e: Event) => {
      const l = (e as CustomEvent<{ link?: Link }>).detail?.link;
      if (l) openEditLink(l);
    };
    const onEditPage = (e: Event) => {
      const p = (e as CustomEvent<{ page?: Page }>).detail?.page;
      if (p) openEditPage(p);
    };
    window.addEventListener("beacon:create-group", onCreateGroup);
    window.addEventListener("beacon:create-page", onCreatePage);
    window.addEventListener("beacon:create-link", onCreateLink);
    window.addEventListener("beacon:edit-group", onEditGroup);
    window.addEventListener("beacon:edit-link", onEditLink);
    window.addEventListener("beacon:edit-page", onEditPage);
    return () => {
      window.removeEventListener("beacon:create-group", onCreateGroup);
      window.removeEventListener("beacon:create-page", onCreatePage);
      window.removeEventListener("beacon:create-link", onCreateLink);
      window.removeEventListener("beacon:edit-group", onEditGroup);
      window.removeEventListener("beacon:edit-link", onEditLink);
      window.removeEventListener("beacon:edit-page", onEditPage);
    };
  }, [
    authenticated,
    openCreateGroup,
    openCreatePage,
    openCreateLink,
    openEditGroup,
    openEditLink,
    openEditPage,
  ]);

  const linkContainers = useMemo(
    () =>
      pageGroups.map((g) => ({
        parentId: g.id,
        items: (linksByGroup.get(g.id) ?? []).map((l) => ({
          id: l.id,
          position: l.position,
          parentId: g.id,
        })),
      })),
    [pageGroups, linksByGroup],
  );

  if (!authenticated) {
    return <>{children}</>;
  }

  const useLinkDrag =
    editMode &&
    editDragTarget === "links" &&
    linkContainers.some((c) => c.items.length > 0);

  // R6-H2: never use `children` (with SortableItem) as Suspense fallback.
  const body = useLinkDrag ? (
    <Suspense fallback={<DragChunkFallback />}>
      <DragModule kind="links" containers={linkContainers} strategy="grid">
        {children}
      </DragModule>
    </Suspense>
  ) : (
    children
  );

  return (
    <>
      {editMode ? (
        <div className="hp-edit-toolbar" data-edit-controls="true">
          <button type="button" className="hp-btn" onClick={openCreatePage}>
            {t("edit.toolbar.newPage")}
          </button>
          {activePage ? (
            <>
              <button
                type="button"
                className="hp-btn"
                onClick={() => openEditPage(activePage)}
              >
                {t("edit.toolbar.editPage")}
              </button>
              <button type="button" className="hp-btn" onClick={openCreateGroup}>
                {t("edit.toolbar.newGroup")}
              </button>
            </>
          ) : null}
          <span className="hp-edit-toolbar-sep" aria-hidden="true" />
          <div
            className="hp-edit-drag-targets"
            role="group"
            aria-label={t("edit.toolbar.reorderTarget")}
          >
            {DRAG_TARGET_IDS.map((id) => (
              <button
                key={id}
                type="button"
                className="hp-btn"
                aria-pressed={editDragTarget === id}
                data-drag-target={id}
                onClick={() => setEditDragTarget(id)}
              >
                {dragTargetLabels[id]}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {body}

      {panel ? (
        <div className="hp-edit-panel-overlay" role="presentation">
          <div
            className="hp-edit-panel"
            role="dialog"
            aria-modal="true"
            aria-label={t("edit.panel.formAria")}
          >
            {panel.kind === "page-create" ? (
              <PageForm onSuccess={closePanel} onCancel={closePanel} />
            ) : null}
            {panel.kind === "page-edit" ? (
              <PageForm
                page={panel.page}
                onSuccess={closePanel}
                onCancel={closePanel}
              />
            ) : null}
            {panel.kind === "group-create" ? (
              <GroupForm
                pageId={panel.pageId}
                onSuccess={closePanel}
                onCancel={closePanel}
              />
            ) : null}
            {panel.kind === "group-edit" ? (
              <GroupForm
                pageId={panel.pageId}
                group={panel.group}
                onSuccess={closePanel}
                onCancel={closePanel}
              />
            ) : null}
            {panel.kind === "link-create" ? (
              <LinkForm
                groupId={panel.groupId}
                onSuccess={closePanel}
                onCancel={closePanel}
              />
            ) : null}
            {panel.kind === "link-edit" ? (
              <LinkForm
                groupId={panel.groupId}
                link={panel.link}
                onSuccess={closePanel}
                onCancel={closePanel}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Fire create-group event (EmptyState / admin controls). */
export function requestCreateGroup(): void {
  window.dispatchEvent(new CustomEvent("beacon:create-group"));
}

export function requestCreateLink(groupId: number): void {
  window.dispatchEvent(
    new CustomEvent("beacon:create-link", { detail: { groupId } }),
  );
}

export function requestEditLink(link: Link): void {
  window.dispatchEvent(
    new CustomEvent("beacon:edit-link", { detail: { link } }),
  );
}

export function requestEditGroup(group: Group): void {
  window.dispatchEvent(
    new CustomEvent("beacon:edit-group", { detail: { group } }),
  );
}
