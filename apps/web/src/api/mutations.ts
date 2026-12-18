/**
 * Optimistic mutations against the single bootstrap cache (design.md §3.4).
 * onMutate patches ['bootstrap']; onError rolls back (seq-guarded);
 * onSuccess exact-patches when latest, else invalidates (R5 M1).
 */

import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type {
  BootstrapResponse,
  CreateEngineInput,
  CreateGroupInput,
  CreateLinkInput,
  CreatePageInput,
  Engine,
  Group,
  Link,
  Page,
  ReorderRequest,
  SettingsPutInput,
  UpdateEngineInput,
  UpdateGroupInput,
  UpdateLinkInput,
  UpdatePageInput,
} from "@beacon/shared";

import { ApiClientError, apiClient } from "./client";
import { generateSlugFromName } from "@beacon/shared";
import { BOOTSTRAP_KEY } from "./queries";

/** Sparse position step (mirrors packages/db helpers; web has no @beacon/db). */
export const POSITION_STEP = 1024;

/** Negative temp ids for optimistic creates (server ids are positive). */
let tempIdSeq = -1;

/**
 * Monotonic seq for concurrent optimistic mutation safety (R5 M1).
 * Each onMutate takes the next value; onError restores only if still latest.
 */
let bootstrapMutationSeq = 0;

export function nextTempId(): number {
  const id = tempIdSeq;
  tempIdSeq -= 1;
  return id;
}

/** Reset temp id counter (tests only). */
export function resetTempIdSeq(start = -1): void {
  tempIdSeq = start;
}

export function getBootstrapMutationSeq(): number {
  return bootstrapMutationSeq;
}

/** Reset mutation seq (tests only). */
export function resetBootstrapMutationSeq(value = 0): void {
  bootstrapMutationSeq = value;
}

export function nextPosition(existing: number[]): number {
  if (existing.length === 0) return POSITION_STEP;
  return Math.max(...existing) + POSITION_STEP;
}

export { generateSlugFromName };

export type MutationSnapshot = {
  previous: BootstrapResponse | undefined;
  /** Seq assigned at onMutate; used to detect concurrent mutations. */
  seq: number;
};

export function getBootstrap(qc: QueryClient): BootstrapResponse | undefined {
  return qc.getQueryData<BootstrapResponse>(BOOTSTRAP_KEY);
}

export function setBootstrap(
  qc: QueryClient,
  data: BootstrapResponse | undefined,
): void {
  qc.setQueryData<BootstrapResponse>(BOOTSTRAP_KEY, data);
}

export function patchBootstrap(
  qc: QueryClient,
  updater: (old: BootstrapResponse) => BootstrapResponse,
): void {
  qc.setQueryData<BootstrapResponse>(BOOTSTRAP_KEY, (old) =>
    old ? updater(old) : old,
  );
}

/** Extract human-readable server error for UI (Requirement 20.4). */
export function mutationErrorMessage(err: unknown): string {
  if (err instanceof ApiClientError) return err.body.error;
  if (err instanceof Error && err.message) return err.message;
  return "Request failed";
}

// ---------------------------------------------------------------------------
// Pure bootstrap patch helpers (Property 52 / unit tests)
// ---------------------------------------------------------------------------

export function toOptimisticPage(
  input: CreatePageInput,
  tempId: number,
  now: number,
  position: number,
): Page {
  return {
    id: tempId,
    slug: input.slug ?? generateSlugFromName(input.name),
    name: input.name,
    icon: input.icon === undefined ? null : input.icon,
    position,
    isPrivate: input.isPrivate === true,
    createdAt: now,
    updatedAt: now,
  };
}

export function toOptimisticGroup(
  input: CreateGroupInput,
  tempId: number,
  now: number,
  position: number,
): Group {
  return {
    id: tempId,
    pageId: input.pageId,
    name: input.name,
    icon: input.icon === undefined ? null : input.icon,
    position,
    collapsed: input.collapsed === true,
    createdAt: now,
    updatedAt: now,
  };
}

export function toOptimisticLink(
  input: CreateLinkInput,
  tempId: number,
  now: number,
  position: number,
): Link {
  return {
    id: tempId,
    groupId: input.groupId,
    title: input.title,
    url: input.url,
    description: input.description === undefined ? null : input.description,
    iconType: input.iconType ?? "favicon",
    iconValue: input.iconValue === undefined ? null : input.iconValue,
    accent: input.accent === undefined ? null : input.accent,
    size: input.size ?? "1x",
    rarity: input.rarity === undefined ? null : input.rarity,
    position,
    createdAt: now,
    updatedAt: now,
  };
}

export function toOptimisticEngine(
  input: CreateEngineInput,
  tempId: number,
  now: number,
  position: number,
): Engine {
  return {
    id: tempId,
    name: input.name,
    urlTemplate: input.urlTemplate,
    bang: input.bang === undefined ? null : input.bang,
    suggestKind: input.suggestKind === undefined ? null : input.suggestKind,
    icon: input.icon === undefined ? null : input.icon,
    position,
    isDefault: input.isDefault === true,
  };
}

export function applyCreatePage(
  data: BootstrapResponse,
  page: Page,
): BootstrapResponse {
  return { ...data, pages: [...data.pages, page] };
}

export function applyUpdatePage(
  data: BootstrapResponse,
  id: number,
  patch: UpdatePageInput,
  now = Date.now(),
): BootstrapResponse {
  return {
    ...data,
    pages: data.pages.map((p) =>
      p.id === id ? { ...p, ...patch, updatedAt: now } : p,
    ),
  };
}

export function applyDeletePage(
  data: BootstrapResponse,
  id: number,
): BootstrapResponse {
  const groupIds = new Set(
    data.groups.filter((g) => g.pageId === id).map((g) => g.id),
  );
  return {
    ...data,
    pages: data.pages.filter((p) => p.id !== id),
    groups: data.groups.filter((g) => g.pageId !== id),
    links: data.links.filter((l) => !groupIds.has(l.groupId)),
  };
}

export function applyCreateGroup(
  data: BootstrapResponse,
  group: Group,
): BootstrapResponse {
  return { ...data, groups: [...data.groups, group] };
}

export function applyUpdateGroup(
  data: BootstrapResponse,
  id: number,
  patch: UpdateGroupInput,
  now = Date.now(),
): BootstrapResponse {
  return {
    ...data,
    groups: data.groups.map((g) =>
      g.id === id ? { ...g, ...patch, updatedAt: now } : g,
    ),
  };
}

export function applyDeleteGroup(
  data: BootstrapResponse,
  id: number,
): BootstrapResponse {
  return {
    ...data,
    groups: data.groups.filter((g) => g.id !== id),
    links: data.links.filter((l) => l.groupId !== id),
  };
}

export function applyCreateLink(
  data: BootstrapResponse,
  link: Link,
): BootstrapResponse {
  return { ...data, links: [...data.links, link] };
}

export function applyUpdateLink(
  data: BootstrapResponse,
  id: number,
  patch: UpdateLinkInput,
  now = Date.now(),
): BootstrapResponse {
  return {
    ...data,
    links: data.links.map((l) =>
      l.id === id ? { ...l, ...patch, updatedAt: now } : l,
    ),
  };
}

export function applyDeleteLink(
  data: BootstrapResponse,
  id: number,
): BootstrapResponse {
  return { ...data, links: data.links.filter((l) => l.id !== id) };
}

export function applyCreateEngine(
  data: BootstrapResponse,
  engine: Engine,
): BootstrapResponse {
  let engines = [...data.engines, engine];
  if (engine.isDefault) {
    engines = engines.map((e) =>
      e.id === engine.id ? e : { ...e, isDefault: false },
    );
  }
  return { ...data, engines };
}

export function applyUpdateEngine(
  data: BootstrapResponse,
  id: number,
  patch: UpdateEngineInput,
): BootstrapResponse {
  let engines = data.engines.map((e) => (e.id === id ? { ...e, ...patch } : e));
  if (patch.isDefault === true) {
    engines = engines.map((e) =>
      e.id === id ? { ...e, isDefault: true } : { ...e, isDefault: false },
    );
  }
  return { ...data, engines };
}

export function applyDeleteEngine(
  data: BootstrapResponse,
  id: number,
): BootstrapResponse {
  const remaining = data.engines.filter((e) => e.id !== id);
  const deleted = data.engines.find((e) => e.id === id);
  if (deleted?.isDefault && remaining.length > 0) {
    const minPos = Math.min(...remaining.map((e) => e.position));
    const promoteId = remaining.find((e) => e.position === minPos)!.id;
    return {
      ...data,
      engines: remaining.map((e) =>
        e.id === promoteId ? { ...e, isDefault: true } : e,
      ),
    };
  }
  return { ...data, engines: remaining };
}

export function applySettingsPut(
  data: BootstrapResponse,
  input: SettingsPutInput,
): BootstrapResponse {
  return {
    ...data,
    settings: { ...data.settings, ...input },
  };
}

export function applyReorder(
  data: BootstrapResponse,
  request: ReorderRequest,
): BootstrapResponse {
  const byId = new Map(request.items.map((i) => [i.id, i]));

  if (request.kind === "pages") {
    return {
      ...data,
      pages: data.pages.map((p) => {
        const item = byId.get(p.id);
        return item ? { ...p, position: item.position } : p;
      }),
    };
  }

  if (request.kind === "engines") {
    return {
      ...data,
      engines: data.engines.map((e) => {
        const item = byId.get(e.id);
        return item ? { ...e, position: item.position } : e;
      }),
    };
  }

  if (request.kind === "groups") {
    return {
      ...data,
      groups: data.groups.map((g) => {
        const item = byId.get(g.id);
        if (!item) return g;
        const pageId =
          item.parentId !== undefined && item.parentId !== null
            ? item.parentId
            : g.pageId;
        return { ...g, position: item.position, pageId };
      }),
    };
  }

  // links
  return {
    ...data,
    links: data.links.map((l) => {
      const item = byId.get(l.id);
      if (!item) return l;
      const groupId =
        item.parentId !== undefined && item.parentId !== null
          ? item.parentId
          : l.groupId;
      return { ...l, position: item.position, groupId };
    }),
  };
}

/** Replace a temp-id entity with the server-created entity. */
export function replaceTempEntity<T extends { id: number }>(
  list: T[],
  tempId: number,
  created: T,
): T[] {
  const idx = list.findIndex((x) => x.id === tempId);
  if (idx === -1) {
    // Temp missing (e.g. concurrent overwrite) — append if not already present
    if (list.some((x) => x.id === created.id)) {
      return list.map((x) => (x.id === created.id ? created : x));
    }
    return [...list, created];
  }
  const next = list.slice();
  next[idx] = created;
  return next;
}

// ---------------------------------------------------------------------------
// Shared mutation lifecycle helpers
// ---------------------------------------------------------------------------

/**
 * Cancel in-flight bootstrap fetches, snapshot cache, assign mutation seq.
 * Exported for unit tests of concurrent rollback (R5 M1).
 */
export async function snapshotBootstrap(
  qc: QueryClient,
): Promise<MutationSnapshot> {
  await qc.cancelQueries({ queryKey: BOOTSTRAP_KEY });
  const seq = ++bootstrapMutationSeq;
  return { previous: getBootstrap(qc), seq };
}

/**
 * Roll back only if this mutation is still the latest bootstrap writer.
 * If a newer mutation already ran onMutate, invalidate instead of restoring
 * a stale snapshot (which would wipe the newer optimistic state).
 */
export function rollback(
  qc: QueryClient,
  ctx: MutationSnapshot | undefined,
  err: unknown,
  onErrorMessage?: (msg: string) => void,
): void {
  if (ctx?.previous !== undefined) {
    if (ctx.seq === bootstrapMutationSeq) {
      setBootstrap(qc, ctx.previous);
    } else {
      // Newer mutation owns the cache — resync rather than clobber.
      void qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
    }
  }
  onErrorMessage?.(mutationErrorMessage(err));
}

/**
 * Apply success patch only if this mutation is still the latest.
 * Otherwise invalidate so we resync rather than clobbering newer optimistic state.
 * Choice: prefer invalidate over blind patch when seq is stale (R5 M1 / T1).
 */
export function commitOnSuccess(
  qc: QueryClient,
  ctx: MutationSnapshot | undefined,
  updater: (old: BootstrapResponse) => BootstrapResponse,
): void {
  if (ctx !== undefined && ctx.seq !== bootstrapMutationSeq) {
    void qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
    return;
  }
  patchBootstrap(qc, updater);
}

export type MutationErrorHandler = (message: string) => void;

// ---------------------------------------------------------------------------
// Page mutations
// ---------------------------------------------------------------------------

export function useCreatePageMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePageInput) =>
      apiClient.post<Page>("/api/pages", input),
    onMutate: async (input) => {
      const snap = await snapshotBootstrap(qc);
      const old = snap.previous;
      if (old) {
        const tempId = nextTempId();
        const now = Date.now();
        const position = nextPosition(old.pages.map((p) => p.position));
        const optimistic = toOptimisticPage(input, tempId, now, position);
        setBootstrap(qc, applyCreatePage(old, optimistic));
        return { ...snap, tempId };
      }
      return { ...snap, tempId: undefined as number | undefined };
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
    onSuccess: (created, _input, ctx) => {
      commitOnSuccess(qc, ctx, (old) => ({
        ...old,
        pages:
          ctx?.tempId !== undefined
            ? replaceTempEntity(old.pages, ctx.tempId, created)
            : old.pages.some((p) => p.id === created.id)
              ? old.pages.map((p) => (p.id === created.id ? created : p))
              : [...old.pages, created],
      }));
    },
  });
}

export function useUpdatePageMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdatePageInput & { id: number }) =>
      apiClient.patch<Page>(`/api/pages/${id}`, input),
    onMutate: async ({ id, ...patch }) => {
      const snap = await snapshotBootstrap(qc);
      if (snap.previous) {
        setBootstrap(qc, applyUpdatePage(snap.previous, id, patch));
      }
      return snap;
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
    onSuccess: (updated, _input, ctx) => {
      commitOnSuccess(qc, ctx, (old) => ({
        ...old,
        pages: old.pages.map((p) => (p.id === updated.id ? updated : p)),
      }));
    },
  });
}

export function useDeletePageMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiClient.delete<void>(`/api/pages/${id}`),
    onMutate: async (id) => {
      const snap = await snapshotBootstrap(qc);
      if (snap.previous) {
        setBootstrap(qc, applyDeletePage(snap.previous, id));
      }
      return snap;
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
  });
}

// ---------------------------------------------------------------------------
// Group mutations
// ---------------------------------------------------------------------------

export function useCreateGroupMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateGroupInput) =>
      apiClient.post<Group>("/api/groups", input),
    onMutate: async (input) => {
      const snap = await snapshotBootstrap(qc);
      const old = snap.previous;
      if (old) {
        const tempId = nextTempId();
        const now = Date.now();
        const siblings = old.groups.filter((g) => g.pageId === input.pageId);
        const position = nextPosition(siblings.map((g) => g.position));
        const optimistic = toOptimisticGroup(input, tempId, now, position);
        setBootstrap(qc, applyCreateGroup(old, optimistic));
        return { ...snap, tempId };
      }
      return { ...snap, tempId: undefined as number | undefined };
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
    onSuccess: (created, _input, ctx) => {
      commitOnSuccess(qc, ctx, (old) => ({
        ...old,
        groups:
          ctx?.tempId !== undefined
            ? replaceTempEntity(old.groups, ctx.tempId, created)
            : old.groups.some((g) => g.id === created.id)
              ? old.groups.map((g) => (g.id === created.id ? created : g))
              : [...old.groups, created],
      }));
    },
  });
}

export function useUpdateGroupMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateGroupInput & { id: number }) =>
      apiClient.patch<Group>(`/api/groups/${id}`, input),
    onMutate: async ({ id, ...patch }) => {
      const snap = await snapshotBootstrap(qc);
      if (snap.previous) {
        setBootstrap(qc, applyUpdateGroup(snap.previous, id, patch));
      }
      return snap;
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
    onSuccess: (updated, _input, ctx) => {
      commitOnSuccess(qc, ctx, (old) => ({
        ...old,
        groups: old.groups.map((g) => (g.id === updated.id ? updated : g)),
      }));
    },
  });
}

export function useDeleteGroupMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiClient.delete<void>(`/api/groups/${id}`),
    onMutate: async (id) => {
      const snap = await snapshotBootstrap(qc);
      if (snap.previous) {
        setBootstrap(qc, applyDeleteGroup(snap.previous, id));
      }
      return snap;
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
  });
}

// ---------------------------------------------------------------------------
// Link mutations
// ---------------------------------------------------------------------------

export function useCreateLinkMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLinkInput) =>
      apiClient.post<Link>("/api/links", input),
    onMutate: async (input) => {
      const snap = await snapshotBootstrap(qc);
      const old = snap.previous;
      if (old && old.groups.some((g) => g.id === input.groupId)) {
        const tempId = nextTempId();
        const now = Date.now();
        const siblings = old.links.filter((l) => l.groupId === input.groupId);
        const position = nextPosition(siblings.map((l) => l.position));
        const optimistic = toOptimisticLink(input, tempId, now, position);
        setBootstrap(qc, applyCreateLink(old, optimistic));
        return { ...snap, tempId, inBootstrap: true };
      }
      return { ...snap, tempId: undefined as number | undefined, inBootstrap: false };
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
    onSuccess: (created, _input, ctx) => {
      if (ctx?.inBootstrap === false) return;
      commitOnSuccess(qc, ctx, (old) =>
        old.groups.some((g) => g.id === created.groupId)
          ? {
              ...old,
              links:
                ctx?.tempId !== undefined
                  ? replaceTempEntity(old.links, ctx.tempId, created)
                  : old.links.some((l) => l.id === created.id)
                    ? old.links.map((l) => (l.id === created.id ? created : l))
                    : [...old.links, created],
            }
          : old,
      );
    },
  });
}

export function useUpdateLinkMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateLinkInput & { id: number }) =>
      apiClient.patch<Link>(`/api/links/${id}`, input),
    onMutate: async ({ id, ...patch }) => {
      const snap = await snapshotBootstrap(qc);
      if (snap.previous) {
        setBootstrap(qc, applyUpdateLink(snap.previous, id, patch));
      }
      return snap;
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
    onSuccess: (updated, _input, ctx) => {
      commitOnSuccess(qc, ctx, (old) => ({
        ...old,
        links: old.links.map((l) => (l.id === updated.id ? updated : l)),
      }));
    },
  });
}

export function useDeleteLinkMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiClient.delete<void>(`/api/links/${id}`),
    onMutate: async (id) => {
      const snap = await snapshotBootstrap(qc);
      if (snap.previous) {
        setBootstrap(qc, applyDeleteLink(snap.previous, id));
      }
      return snap;
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
  });
}

// ---------------------------------------------------------------------------
// Engine mutations
// ---------------------------------------------------------------------------

export function useCreateEngineMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateEngineInput) =>
      apiClient.post<Engine>("/api/engines", input),
    onMutate: async (input) => {
      const snap = await snapshotBootstrap(qc);
      const old = snap.previous;
      if (old) {
        const tempId = nextTempId();
        const now = Date.now();
        const position = nextPosition(old.engines.map((e) => e.position));
        const optimistic = toOptimisticEngine(input, tempId, now, position);
        setBootstrap(qc, applyCreateEngine(old, optimistic));
        return { ...snap, tempId };
      }
      return { ...snap, tempId: undefined as number | undefined };
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
    onSuccess: (created, _input, ctx) => {
      commitOnSuccess(qc, ctx, (old) => {
        let engines =
          ctx?.tempId !== undefined
            ? replaceTempEntity(old.engines, ctx.tempId, created)
            : old.engines.some((e) => e.id === created.id)
              ? old.engines.map((e) => (e.id === created.id ? created : e))
              : [...old.engines, created];
        if (created.isDefault) {
          engines = engines.map((e) =>
            e.id === created.id ? e : { ...e, isDefault: false },
          );
        }
        return { ...old, engines };
      });
    },
  });
}

export function useUpdateEngineMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateEngineInput & { id: number }) =>
      apiClient.patch<Engine>(`/api/engines/${id}`, input),
    onMutate: async ({ id, ...patch }) => {
      const snap = await snapshotBootstrap(qc);
      if (snap.previous) {
        setBootstrap(qc, applyUpdateEngine(snap.previous, id, patch));
      }
      return snap;
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
    onSuccess: (updated, _input, ctx) => {
      commitOnSuccess(qc, ctx, (old) => {
        let engines = old.engines.map((e) =>
          e.id === updated.id ? updated : e,
        );
        if (updated.isDefault) {
          engines = engines.map((e) =>
            e.id === updated.id ? e : { ...e, isDefault: false },
          );
        }
        return { ...old, engines };
      });
    },
  });
}

export function useDeleteEngineMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiClient.delete<void>(`/api/engines/${id}`),
    onMutate: async (id) => {
      const snap = await snapshotBootstrap(qc);
      if (snap.previous) {
        setBootstrap(qc, applyDeleteEngine(snap.previous, id));
      }
      return snap;
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
  });
}

// ---------------------------------------------------------------------------
// Settings + reorder
// ---------------------------------------------------------------------------

export function useUpdateSettingsMutation(
  onErrorMessage?: MutationErrorHandler,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SettingsPutInput) =>
      apiClient.put<Record<string, unknown>>("/api/settings", input),
    onMutate: async (input) => {
      const snap = await snapshotBootstrap(qc);
      if (snap.previous) {
        setBootstrap(qc, applySettingsPut(snap.previous, input));
      }
      return snap;
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
    onSuccess: (settings, _input, ctx) => {
      commitOnSuccess(qc, ctx, (old) => ({
        ...old,
        settings: { ...old.settings, ...settings },
      }));
    },
  });
}

export function useReorderMutation(onErrorMessage?: MutationErrorHandler) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ReorderRequest) =>
      apiClient.patch<{ updated: number }>("/api/reorder", input),
    onMutate: async (input) => {
      const snap = await snapshotBootstrap(qc);
      if (snap.previous) {
        setBootstrap(qc, applyReorder(snap.previous, input));
      }
      return snap;
    },
    onError: (err, _input, ctx) => rollback(qc, ctx, err, onErrorMessage),
    // Server returns { updated: n } — keep optimistic order (or invalidate later)
  });
}

/** Convenience bundles matching design.md naming. */
export function usePageMutations(onErrorMessage?: MutationErrorHandler) {
  return {
    create: useCreatePageMutation(onErrorMessage),
    update: useUpdatePageMutation(onErrorMessage),
    remove: useDeletePageMutation(onErrorMessage),
  };
}

export function useGroupMutations(onErrorMessage?: MutationErrorHandler) {
  return {
    create: useCreateGroupMutation(onErrorMessage),
    update: useUpdateGroupMutation(onErrorMessage),
    remove: useDeleteGroupMutation(onErrorMessage),
  };
}

export function useLinkMutations(onErrorMessage?: MutationErrorHandler) {
  return {
    create: useCreateLinkMutation(onErrorMessage),
    update: useUpdateLinkMutation(onErrorMessage),
    remove: useDeleteLinkMutation(onErrorMessage),
  };
}

export function useEngineMutations(onErrorMessage?: MutationErrorHandler) {
  return {
    create: useCreateEngineMutation(onErrorMessage),
    update: useUpdateEngineMutation(onErrorMessage),
    remove: useDeleteEngineMutation(onErrorMessage),
  };
}
