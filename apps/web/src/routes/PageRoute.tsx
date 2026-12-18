import { lazy, Suspense, useEffect, useMemo, type ReactNode } from "react";
import { Navigate, useLocation, useParams } from "react-router-dom";
import { Orbit } from "lucide-react";
import type { Group, Link } from "@beacon/shared";

import { useBootstrapQuery } from "../api/queries";
import { useT } from "../copy";
import { lucideIconProps } from "../lib/lucide";
import { LoginEntry } from "../features/auth/LoginEntry";
import { EditModeToggle } from "../features/edit/EditModeToggle";
import { CardShowcase } from "../features/cards/CardShowcase";
import { useCardShowcaseStore } from "../features/cards/card-showcase-store";
import { EmptyState } from "../features/cards/EmptyState";
import { Clock } from "../features/clock/Clock";
import {
  EditChrome,
  requestCreateGroup,
  requestCreateLink,
  requestEditGroup,
  requestEditLink,
} from "../features/edit/EditChrome";
import { GroupDragList } from "../features/edit/GroupDragList";
import { GroupSection } from "../features/groups/GroupSection";
import { SearchField } from "../features/search/SearchField";
import { PageTabs } from "../features/tabs/PageTabs";
import { useVaultStore } from "../features/vault/vault-store";
import { useUiStore } from "../hooks/useUiStore";

const HiddenGroupSection = lazy(() =>
  import("../features/vault/HiddenGroupSection").then((m) => ({
    default: m.HiddenGroupSection,
  })),
);

/**
 * Active page route `/p/:slug` (design.md §2 routes).
 * Composes clock, tabs, search, groups, cards, empty state, edit chrome.
 * Group reorder uses GroupDragList only when editDragTarget === "groups"
 * (mutually exclusive with link MultiContainerDragSorter).
 */
export function PageRoute({ actions }: { actions?: ReactNode } = {}) {
  const { slug } = useParams<{ slug: string }>();
  const { search } = useLocation();
  const setActivePageSlug = useUiStore((s) => s.setActivePageSlug);
  const editMode = useUiStore((s) => s.editMode);
  const editDragTarget = useUiStore((s) => s.editDragTarget);
  const vaultVisible = useVaultStore((s) => s.unlocked || s.loading);
  const { data, isError, refetch } = useBootstrapQuery();
  const authenticated = Boolean(data?.authenticated);
  const t = useT();

  const pages = useMemo(
    () =>
      (data?.pages ?? [])
        .slice()
        .sort((a, b) => a.position - b.position),
    [data?.pages],
  );

  const slugExists = Boolean(slug && pages.some((p) => p.slug === slug));
  const fallbackSlug = pages[0]?.slug ?? null;
  const effectiveSlug = slugExists ? slug! : fallbackSlug;
  const slugMissing = Boolean(
    data && pages.length > 0 && slug && !slugExists,
  );

  const activePage = useMemo(
    () => pages.find((p) => p.slug === effectiveSlug) ?? null,
    [pages, effectiveSlug],
  );

  const pageGroups: Group[] = useMemo(() => {
    if (!activePage) return [];
    return (data?.groups ?? [])
      .filter((g) => g.pageId === activePage.id)
      .slice()
      .sort((a, b) => a.position - b.position);
  }, [data?.groups, activePage]);

  const linksByGroup = useMemo(() => {
    const map = new Map<number, Link[]>();
    const groupIds = new Set(pageGroups.map((g) => g.id));
    for (const link of data?.links ?? []) {
      if (!groupIds.has(link.groupId)) continue;
      const list = map.get(link.groupId);
      if (list) list.push(link);
      else map.set(link.groupId, [link]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.position - b.position);
    }
    return map;
  }, [data?.links, pageGroups]);

  const totalLinks = useMemo(() => {
    let n = 0;
    for (const list of linksByGroup.values()) n += list.length;
    return n;
  }, [linksByGroup]);

  useEffect(() => {
    if (useUiStore.getState().activePageSlug !== effectiveSlug) {
      setActivePageSlug(effectiveSlug);
    }
    useCardShowcaseStore.getState().dismissImmediate();
  }, [effectiveSlug, setActivePageSlug]);

  useEffect(() => {
    if (editMode) {
      useCardShowcaseStore.getState().dismissImmediate();
    }
  }, [editMode]);

  if (data && data.initialized === false) {
    return <Navigate to={{ pathname: "/setup", search }} replace />;
  }

  const groupSortEnabled =
    editMode && authenticated && editDragTarget === "groups" && !!activePage;

  // Link sortable shells only when drag target is links (single DndContext).
  const linkEditChrome =
    editMode && authenticated && editDragTarget === "links";

  const renderGroup = (group: Group, index: number) => {
    const links = linksByGroup.get(group.id) ?? [];
    // Approximate stagger base from prior groups' link counts.
    let base = 0;
    for (let i = 0; i < index; i++) {
      const g = pageGroups[i];
      if (g) base += linksByGroup.get(g.id)?.length ?? 0;
    }
    return (
      <GroupSection
        key={group.id}
        group={group}
        links={links}
        staggerBase={base}
        editMode={linkEditChrome}
        // Guests: local collapse only — never PATCH (R7 guest write).
        persistCollapse={authenticated}
        onEditGroup={
          authenticated
            ? (g) => {
                requestEditGroup(g);
              }
            : undefined
        }
        onAddLink={
          authenticated
            ? (groupId) => {
                requestCreateLink(groupId);
              }
            : undefined
        }
        onEditLink={
          authenticated
            ? (link) => {
                requestEditLink(link);
              }
            : undefined
        }
      />
    );
  };

  const content = !data ? (
    <div className="hp-placeholder" role="status">
      {isError ? <>{t("home.failed")} <button className="hp-btn" onClick={() => void refetch()}>{t("weather.retry")}</button></> : t("setup.loading")}
    </div>
  ) : !activePage && !authenticated ? (
    <p className="hp-placeholder" role="status">{t("home.empty")}</p>
  ) : totalLinks === 0 && pageGroups.length === 0 ? (
      <EmptyState
        isAdmin={authenticated && !!activePage}
        hasGroups={false}
        onCreateGroup={
          authenticated
            ? () => {
                requestCreateGroup();
              }
            : undefined
        }
      />
    ) : totalLinks === 0 && pageGroups.length > 0 ? (
      // Groups exist but no links: groups list + empty guidance OUTSIDE sortable shells (R7-H2).
      <>
        <GroupDragList
          pageId={activePage?.id ?? 0}
          groups={pageGroups}
          enabled={groupSortEnabled}
        >
          {(group, index) => renderGroup(group, index)}
        </GroupDragList>
        <EmptyState
          isAdmin={authenticated}
          hasGroups
          onCreateGroup={
            authenticated
              ? () => {
                  requestCreateGroup();
                }
              : undefined
          }
        />
      </>
    ) : activePage ? (
      <GroupDragList
        pageId={activePage.id}
        groups={pageGroups}
        enabled={groupSortEnabled}
      >
        {(group, index) => renderGroup(group, index)}
      </GroupDragList>
    ) : null;

  return (
    <main
      className="hp-page"
      data-page={effectiveSlug ?? ""}
      data-page-slug={slug ?? ""}
      data-drag-target={editMode ? editDragTarget : "none"}
    >
      <header className="hp-masthead">
        <div className="hp-brand"><Orbit {...lucideIconProps(24)} aria-hidden />Beacon</div>
        <PageTabs pages={pages} />
        <div className="hp-actions">
          {actions}
          <EditModeToggle authenticated={authenticated} />
          <LoginEntry />
        </div>
      </header>
      <div className="hp-page-header">
        <Clock />
        <SearchField />
      </div>

      <div className="hp-page-body">
        <div className="hp-content-below-search">
          {vaultVisible ? (
            <Suspense fallback={null}>
              <HiddenGroupSection
                authenticated={authenticated}
                editMode={editMode}
              />
            </Suspense>
          ) : null}

          {slugMissing ? (
            <p className="hp-slug-missing" role="status">
              {t("page.slugMissing", {
                slug: slug ?? "",
                fallback: effectiveSlug ?? "",
              })}
            </p>
          ) : null}

          <EditChrome
            authenticated={authenticated}
            activePage={activePage}
            pageGroups={pageGroups}
            linksByGroup={linksByGroup}
          >
            {content}
          </EditChrome>
        </div>
      </div>
      <CardShowcase />
    </main>
  );
}
