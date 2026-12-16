/**
 * dnd-kit drag sorter (design.md §4.8, Requirements 21.1–21.8).
 * Load only when editMode is true via dynamic import from parent routes.
 */

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  horizontalListSortingStrategy,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  type SortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { ReorderKind, ReorderRequest } from "@beacon/shared";
import { GripVertical } from "lucide-react";

import { useReorderMutation } from "../../api/mutations";
import {
  buildAdjacentSwapRequest,
  formatDragAnnounce,
  planCrossParentDrop,
  planSameParentDrop,
  toReorderRequest,
  type MoveDirection,
  type PositionedItem,
} from "./drag-logic";
import { MoveButtons } from "./MoveButtons";

/**
 * Combine prop `disabled` with in-flight reorder pending so a second
 * drag/adjacent move cannot PATCH while the previous mutation is open.
 */
export function reorderInteractionBlocked(
  disabled: boolean,
  isPending: boolean,
): boolean {
  return disabled || isPending;
}

// ---------------------------------------------------------------------------
// Live region (Property 53)
// ---------------------------------------------------------------------------

export function DragLiveRegion({ text }: { text: string }) {
  return (
    <div
      className="hp-drag-live visually-hidden"
      aria-live="polite"
      aria-atomic="true"
      data-drag-announce="true"
    >
      {text}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Context for nested SortableItem / DragHandle
// ---------------------------------------------------------------------------

interface DragSorterContextValue {
  kind: ReorderKind;
  activeId: UniqueIdentifier | null;
  announce: string;
  setAnnounce: (text: string) => void;
  itemsById: Map<number, PositionedItem>;
  orderedIds: number[];
  parentId: number | null | undefined;
  disabled: boolean;
  onAdjacentMove: (id: number, direction: MoveDirection) => void;
}

const DragSorterCtx = createContext<DragSorterContextValue | null>(null);

function useDragSorterCtx(): DragSorterContextValue {
  const ctx = useContext(DragSorterCtx);
  if (!ctx) {
    throw new Error("SortableItem / DragHandle must be used inside DragSorter");
  }
  return ctx;
}

// ---------------------------------------------------------------------------
// Strategy map
// ---------------------------------------------------------------------------

export type DragStrategy = "vertical" | "horizontal" | "grid";

function resolveStrategy(strategy: DragStrategy): SortingStrategy {
  if (strategy === "horizontal") return horizontalListSortingStrategy;
  if (strategy === "grid") return rectSortingStrategy;
  return verticalListSortingStrategy;
}

// ---------------------------------------------------------------------------
// DragSorter — single-parent list
// ---------------------------------------------------------------------------

export interface DragSorterProps {
  kind: ReorderKind;
  /** Items in current display order (already sorted by position). */
  items: PositionedItem[];
  /**
   * Shared parent id for this list (pageId for groups, groupId for links).
   * Used when building adjacent swap requests; omit for pages/engines.
   */
  parentId?: number | null;
  strategy?: DragStrategy;
  disabled?: boolean;
  children: ReactNode;
  /**
   * Optional external handler. When omitted, uses useReorderMutation.
   * Useful for tests and multi-container parents that own the mutation.
   */
  onReorder?: (request: ReorderRequest) => void;
  /** Mutation error surface (only when using internal mutation). */
  onErrorMessage?: (message: string) => void;
}

/**
 * Sortable list provider: PointerSensor(4px) + KeyboardSensor.
 * Drop calls computeDropPosition / rebalance / PATCH /api/reorder once.
 */
export function DragSorter({
  kind,
  items,
  parentId,
  strategy = "vertical",
  disabled = false,
  children,
  onReorder,
  onErrorMessage,
}: DragSorterProps) {
  const internal = useReorderMutation(onErrorMessage);
  /** Local guard when parent owns submit via `onReorder` (no mutation isPending). */
  const [localPending, setLocalPending] = useState(false);
  const localPendingRef = useRef(false);
  const isPending = onReorder ? localPending : internal.isPending;
  const block = reorderInteractionBlocked(disabled, isPending);

  // Clear external in-flight once parent re-renders list (optimistic / server).
  useEffect(() => {
    localPendingRef.current = false;
    setLocalPending(false);
  }, [items]);

  const submit = useCallback(
    (request: ReorderRequest) => {
      if (onReorder) {
        // Ref blocks same-tick re-entry before state re-render.
        if (localPendingRef.current) return;
        localPendingRef.current = true;
        setLocalPending(true);
        onReorder(request);
      } else {
        if (internal.isPending) return;
        internal.mutate(request);
      }
    },
    [onReorder, internal],
  );

  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const [announce, setAnnounce] = useState("");

  const orderedIds = useMemo(() => items.map((i) => i.id), [items]);
  const itemsById = useMemo(
    () => new Map(items.map((i) => [i.id, i])),
    [items],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 4 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const announceIndex = useCallback(
    (id: UniqueIdentifier) => {
      const idx = orderedIds.indexOf(Number(id));
      if (idx < 0) return;
      setAnnounce(formatDragAnnounce(idx, orderedIds.length));
    },
    [orderedIds],
  );

  const onDragStart = useCallback(
    (event: DragStartEvent) => {
      if (block) return;
      setActiveId(event.active.id);
      announceIndex(event.active.id);
    },
    [announceIndex, block],
  );

  const onDragOver = useCallback(
    (event: DragOverEvent) => {
      if (event.over) {
        // During keyboard drag, over tracks projected slot — announce that index.
        const overIdx = orderedIds.indexOf(Number(event.over.id));
        if (overIdx >= 0) {
          setAnnounce(formatDragAnnounce(overIdx, orderedIds.length));
        }
      }
    },
    [orderedIds],
  );

  const onDragCancel = useCallback(() => {
    setActiveId(null);
    setAnnounce("");
  }, []);

  const onDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveId(null);
      setAnnounce("");
      const { active, over } = event;
      if (!over || active.id === over.id || block) return;

      const activeNum = Number(active.id);
      const overNum = Number(over.id);
      const plan = planSameParentDrop(items, activeNum, overNum);
      if (!plan || plan.length === 0) return;
      submit(toReorderRequest(kind, plan));
    },
    [block, items, kind, submit],
  );

  const onAdjacentMove = useCallback(
    (id: number, direction: MoveDirection) => {
      if (block) return;
      const index = orderedIds.indexOf(id);
      if (index < 0) return;
      const request = buildAdjacentSwapRequest(kind, items, index, direction);
      if (!request) return;
      submit(request);
    },
    [block, items, kind, orderedIds, submit],
  );

  const ctx: DragSorterContextValue = {
    kind,
    activeId,
    announce,
    setAnnounce,
    itemsById,
    orderedIds,
    parentId,
    disabled: block,
    onAdjacentMove,
  };

  return (
    <DragSorterCtx.Provider value={ctx}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        <SortableContext
          items={orderedIds}
          strategy={resolveStrategy(strategy)}
          disabled={block}
        >
          {children}
        </SortableContext>
        <DragLiveRegion text={announce} />
      </DndContext>
    </DragSorterCtx.Provider>
  );
}

// ---------------------------------------------------------------------------
// Multi-container (links across groups on one page)
// ---------------------------------------------------------------------------

export interface DragContainer {
  parentId: number;
  items: PositionedItem[];
}

export interface MultiContainerDragSorterProps {
  kind: "links" | "groups";
  containers: DragContainer[];
  strategy?: DragStrategy;
  disabled?: boolean;
  children: ReactNode;
  onReorder?: (request: ReorderRequest) => void;
  onErrorMessage?: (message: string) => void;
}

/**
 * Cross-parent drag for links (or groups across pages if wired).
 * `over.data.current` should carry `{ parentId, sortable?: { index } }`
 * via SortableItem `data` prop.
 */
export function MultiContainerDragSorter({
  kind,
  containers,
  strategy = "grid",
  disabled = false,
  children,
  onReorder,
  onErrorMessage,
}: MultiContainerDragSorterProps) {
  const internal = useReorderMutation(onErrorMessage);
  /** Local guard when parent owns submit via `onReorder` (no mutation isPending). */
  const [localPending, setLocalPending] = useState(false);
  const localPendingRef = useRef(false);
  const isPending = onReorder ? localPending : internal.isPending;
  const block = reorderInteractionBlocked(disabled, isPending);

  // Clear external in-flight once parent re-renders containers (optimistic / server).
  useEffect(() => {
    localPendingRef.current = false;
    setLocalPending(false);
  }, [containers]);

  const submit = useCallback(
    (request: ReorderRequest) => {
      if (onReorder) {
        // Ref blocks same-tick re-entry before state re-render.
        if (localPendingRef.current) return;
        localPendingRef.current = true;
        setLocalPending(true);
        onReorder(request);
      } else {
        if (internal.isPending) return;
        internal.mutate(request);
      }
    },
    [onReorder, internal],
  );

  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const [announce, setAnnounce] = useState("");

  const flatItems = useMemo(
    () => containers.flatMap((c) => c.items.map((i) => ({ ...i, parentId: c.parentId }))),
    [containers],
  );
  const orderedIds = useMemo(() => flatItems.map((i) => i.id), [flatItems]);
  const itemsById = useMemo(
    () => new Map(flatItems.map((i) => [i.id, i])),
    [flatItems],
  );
  const parentOf = useMemo(() => {
    const m = new Map<number, number>();
    for (const c of containers) {
      for (const item of c.items) m.set(item.id, c.parentId);
    }
    return m;
  }, [containers]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const siblingsOf = useCallback(
    (parentId: number) =>
      containers.find((c) => c.parentId === parentId)?.items ?? [],
    [containers],
  );

  const onDragStart = useCallback(
    (event: DragStartEvent) => {
      if (block) return;
      setActiveId(event.active.id);
      const pid = parentOf.get(Number(event.active.id));
      if (pid == null) return;
      const sibs = siblingsOf(pid);
      const idx = sibs.findIndex((s) => s.id === Number(event.active.id));
      if (idx >= 0) setAnnounce(formatDragAnnounce(idx, sibs.length));
    },
    [block, parentOf, siblingsOf],
  );

  const onDragOver = useCallback(
    (event: DragOverEvent) => {
      if (!event.over) return;
      const overData = event.over.data.current as
        | { parentId?: number }
        | undefined;
      const overParent =
        overData?.parentId ?? parentOf.get(Number(event.over.id));
      if (overParent == null) return;
      const sibs = siblingsOf(overParent);
      const idx = sibs.findIndex((s) => s.id === Number(event.over!.id));
      const announceIdx = idx >= 0 ? idx : sibs.length;
      setAnnounce(formatDragAnnounce(Math.min(announceIdx, Math.max(sibs.length - 1, 0)), Math.max(sibs.length, 1)));
    },
    [parentOf, siblingsOf],
  );

  const onDragCancel = useCallback(() => {
    setActiveId(null);
    setAnnounce("");
  }, []);

  const onDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveId(null);
      setAnnounce("");
      const { active, over } = event;
      if (!over || block) return;

      const activeNum = Number(active.id);
      if (!Number.isFinite(activeNum)) return;

      const overNum = Number(over.id);
      const sourceParent = parentOf.get(activeNum);
      const overData = over.data.current as
        | { parentId?: number; type?: string }
        | undefined;

      // Empty-group droppable (id is non-numeric string `group-drop-*`).
      const isEmptyGroupDrop =
        overData?.type === "group-drop" &&
        typeof overData.parentId === "number";

      const targetParent = isEmptyGroupDrop
        ? overData.parentId
        : (overData?.parentId ??
          (Number.isFinite(overNum) ? parentOf.get(overNum) : undefined) ??
          sourceParent);

      if (sourceParent == null || targetParent == null) return;

      if (sourceParent === targetParent && !isEmptyGroupDrop) {
        if (activeNum === overNum) return;
        const plan = planSameParentDrop(
          siblingsOf(sourceParent),
          activeNum,
          overNum,
        );
        if (!plan) return;
        submit(toReorderRequest(kind, plan));
        return;
      }

      // Cross-parent or into empty group: drop index = over item index / end
      const targetSibs = siblingsOf(targetParent).filter(
        (i) => i.id !== activeNum,
      );
      let dropIndex = isEmptyGroupDrop
        ? targetSibs.length
        : targetSibs.findIndex((i) => i.id === overNum);
      if (dropIndex < 0) dropIndex = targetSibs.length;
      const plan = planCrossParentDrop(
        targetSibs,
        activeNum,
        targetParent,
        dropIndex,
      );
      submit(toReorderRequest(kind, plan));
    },
    [block, kind, parentOf, siblingsOf, submit],
  );

  const onAdjacentMove = useCallback(
    (id: number, direction: MoveDirection) => {
      if (block) return;
      const pid = parentOf.get(id);
      if (pid == null) return;
      const sibs = siblingsOf(pid);
      const index = sibs.findIndex((s) => s.id === id);
      if (index < 0) return;
      const request = buildAdjacentSwapRequest(kind, sibs, index, direction);
      if (!request) return;
      submit(request);
    },
    [block, kind, parentOf, siblingsOf, submit],
  );

  const ctx: DragSorterContextValue = {
    kind,
    activeId,
    announce,
    setAnnounce,
    itemsById,
    orderedIds,
    parentId: undefined,
    disabled: block,
    onAdjacentMove,
  };

  // Flatten ids for SortableContext — items may span multiple DOM containers.
  const allIds = orderedIds;

  return (
    <DragSorterCtx.Provider value={ctx}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        <SortableContext
          items={allIds}
          strategy={resolveStrategy(strategy)}
          disabled={block}
        >
          {children}
        </SortableContext>
        <DragLiveRegion text={announce} />
      </DndContext>
    </DragSorterCtx.Provider>
  );
}

// ---------------------------------------------------------------------------
// Empty group droppable (R6: drag links into groups with zero children)
// ---------------------------------------------------------------------------

/** Stable dnd-kit id for an empty group drop surface. */
export function groupDropId(groupId: number): string {
  return `group-drop-${groupId}`;
}

export interface GroupDropZoneProps {
  groupId: number;
  label?: string;
  className?: string;
}

/**
 * Droppable surface for empty groups. Must sit under MultiContainerDragSorter.
 */
export function GroupDropZone({
  groupId,
  label = "Drop links here",
  className,
}: GroupDropZoneProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: groupDropId(groupId),
    data: { parentId: groupId, type: "group-drop" },
  });

  return (
    <div
      ref={setNodeRef}
      className={className ?? "hp-group-drop-zone"}
      data-group-drop={String(groupId)}
      data-drop-over={isOver ? "true" : "false"}
      role="status"
    >
      {label}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sortable item + handle
// ---------------------------------------------------------------------------

export interface SortableItemProps {
  id: number;
  /** Extra dnd-kit data (e.g. parentId for multi-container). */
  data?: Record<string, unknown>;
  className?: string;
  children: ReactNode;
  style?: CSSProperties;
}

export function SortableItem({
  id,
  data,
  className,
  children,
  style,
}: SortableItemProps) {
  const { disabled, activeId } = useDragSorterCtx();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id,
    disabled,
    data: { ...data, id },
  });

  const mergedStyle: CSSProperties = {
    ...style,
    transform: CSS.Transform.toString(transform),
    transition:
      transition ??
      "transform 300ms var(--hp-ease, cubic-bezier(0.16, 1, 0.3, 1))",
    opacity: isDragging || activeId === id ? 0.85 : undefined,
    zIndex: isDragging ? 10 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      className={className}
      style={mergedStyle}
      data-sortable-id={id}
      data-dragging={isDragging ? "true" : "false"}
      {...attributes}
    >
      <SortableItemInner
        id={id}
        setActivatorNodeRef={setActivatorNodeRef}
        listeners={listeners}
      >
        {children}
      </SortableItemInner>
    </div>
  );
}

const ActivatorCtx = createContext<{
  setActivatorNodeRef: (el: HTMLElement | null) => void;
  listeners: ReturnType<typeof useSortable>["listeners"];
  id: number;
} | null>(null);

function SortableItemInner({
  id,
  setActivatorNodeRef,
  listeners,
  children,
}: {
  id: number;
  setActivatorNodeRef: (el: HTMLElement | null) => void;
  listeners: ReturnType<typeof useSortable>["listeners"];
  children: ReactNode;
}) {
  return (
    <ActivatorCtx.Provider value={{ setActivatorNodeRef, listeners, id }}>
      {children}
    </ActivatorCtx.Provider>
  );
}

export interface DragHandleProps {
  label?: string;
  className?: string;
}

/**
 * Focusable drag handle. Space/Enter starts keyboard drag via KeyboardSensor.
 * Hidden outside edit mode via CSS `.hp-drag-handle` + `html[data-edit-mode]`.
 */
export function DragHandle({ label = "Drag to reorder", className }: DragHandleProps) {
  const activator = useContext(ActivatorCtx);
  if (!activator) {
    // Allow standalone handle markup for SSR/static tests
    return (
      <button
        type="button"
        className={className ?? "hp-drag-handle"}
        aria-label={label}
        data-drag-handle="true"
      >
        <GripVertical size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
    );
  }

  return (
    <button
      type="button"
      ref={activator.setActivatorNodeRef}
      className={className ?? "hp-drag-handle"}
      aria-label={label}
      data-drag-handle="true"
      {...activator.listeners}
    >
      <GripVertical size={16} strokeWidth={1.5} aria-hidden="true" />
    </button>
  );
}

export interface SortableMoveControlsProps {
  id: number;
  itemLabel?: string;
  forceShow?: boolean;
}

/** Mobile up/down controls bound to the current DragSorter list. */
export function SortableMoveControls({
  id,
  itemLabel,
  forceShow,
}: SortableMoveControlsProps) {
  const { orderedIds, onAdjacentMove, disabled, itemsById, parentId } =
    useDragSorterCtx();

  // Prefer siblings sharing the same parent when multi-container.
  const item = itemsById.get(id);
  const siblingIds = useMemo(() => {
    if (item?.parentId != null) {
      return orderedIds.filter((oid) => {
        const o = itemsById.get(oid);
        return o?.parentId === item.parentId;
      });
    }
    if (parentId != null) {
      return orderedIds.filter((oid) => {
        const o = itemsById.get(oid);
        return o?.parentId == null || o.parentId === parentId;
      });
    }
    return orderedIds;
  }, [item?.parentId, itemsById, orderedIds, parentId]);

  const index = siblingIds.indexOf(id);
  if (index < 0) return null;

  return (
    <MoveButtons
      index={index}
      total={siblingIds.length}
      itemLabel={itemLabel}
      forceShow={forceShow}
      disabled={disabled}
      onMove={(dir) => onAdjacentMove(id, dir)}
    />
  );
}

// Re-exports for convenience
export { formatDragAnnounce, swapAdjacent, buildAdjacentSwapItems } from "./drag-logic";
export {
  computeDropPosition,
  rebalance,
  crossParentMove,
  POSITION_STEP,
} from "./position";
export { MoveButtons } from "./MoveButtons";
