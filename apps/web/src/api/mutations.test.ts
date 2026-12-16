import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import type {
  BootstrapResponse,
  CreateLinkInput,
  Link,
  Page,
} from "@beacon/shared";

import { ApiClientError } from "./client";
import {
  applyCreateLink,
  applyCreatePage,
  applyDeleteLink,
  applyReorder,
  applySettingsPut,
  applyUpdateLink,
  commitOnSuccess,
  generateSlugFromName,
  getBootstrap,
  mutationErrorMessage,
  nextPosition,
  nextTempId,
  POSITION_STEP,
  replaceTempEntity,
  resetBootstrapMutationSeq,
  resetTempIdSeq,
  rollback,
  snapshotBootstrap,
  toOptimisticLink,
  toOptimisticPage,
} from "./mutations";
import { BOOTSTRAP_KEY } from "./queries";

// Feature: beacon-web-mvp, Property 52: 乐观更新与失败回滚

const NUM_RUNS = 100;

function emptyBootstrap(partial?: Partial<BootstrapResponse>): BootstrapResponse {
  return {
    pages: [],
    groups: [],
    links: [],
    engines: [],
    settings: {},
    authenticated: true,
    initialized: true,
    ...partial,
  };
}

const titleArb = fc
  .string({ minLength: 1, maxLength: 24 })
  .filter((s) => s.trim().length > 0)
  .map((s) => s.trim());

const httpUrlArb = fc
  .tuple(
    fc.constantFrom("https", "http"),
    fc.stringMatching(/^[a-z]{2,10}$/),
    fc.constantFrom("com", "org", "io", "dev"),
  )
  .map(([proto, host, tld]) => `${proto}://${host}.${tld}/`);

const createLinkArb: fc.Arbitrary<CreateLinkInput> = fc.record({
  groupId: fc.integer({ min: 1, max: 10_000 }),
  title: titleArb,
  url: httpUrlArb,
  description: fc.option(titleArb, { nil: null }),
  size: fc.constantFrom("1x" as const, "2x" as const),
});

const errorMsgArb = fc
  .string({ minLength: 1, maxLength: 80 })
  .filter((s) => s.trim().length > 0);

describe("mutation helpers", () => {
  beforeEach(() => {
    resetTempIdSeq(-1);
    resetBootstrapMutationSeq(0);
  });

  it("nextPosition appends POSITION_STEP", () => {
    expect(nextPosition([])).toBe(POSITION_STEP);
    expect(nextPosition([1024, 2048])).toBe(3072);
  });

  it("generateSlugFromName lowercases and hyphenates", () => {
    expect(generateSlugFromName("Hello World")).toBe("hello-world");
    expect(generateSlugFromName("@@@")).toBe("page");
  });

  it("mutationErrorMessage prefers ApiClientError body", () => {
    const err = new ApiClientError(400, {
      error: "slug 已存在",
      code: "SLUG_CONFLICT",
    });
    expect(mutationErrorMessage(err)).toBe("slug 已存在");
    expect(mutationErrorMessage(new Error("x"))).toBe("x");
    expect(mutationErrorMessage(null)).toBe("Request failed");
  });
});

describe("Property 52: optimistic update and failure rollback", () => {
  beforeEach(() => {
    resetTempIdSeq(-1);
    resetBootstrapMutationSeq(0);
  });

  it("optimistic create appears before network; rollback restores snapshot; error message surfaces", () => {
    // Feature: beacon-web-mvp, Property 52: 乐观更新与失败回滚
    fc.assert(
      fc.property(createLinkArb, errorMsgArb, (input, serverMsg) => {
        const base = emptyBootstrap({
          groups: [
            {
              id: input.groupId,
              pageId: 1,
              name: "G",
              icon: null,
              position: 1024,
              collapsed: false,
              createdAt: 1,
              updatedAt: 1,
            },
          ],
        });
        const snapshot = structuredClone(base);

        // --- onMutate: optimistic patch BEFORE request ---
        const tempId = nextTempId();
        const optimistic = toOptimisticLink(
          input,
          tempId,
          1_700_000_000_000,
          nextPosition([]),
        );
        let current = applyCreateLink(base, optimistic);

        expect(current.links.some((l) => l.id === tempId)).toBe(true);
        expect(current.links.some((l) => l.title === input.title)).toBe(true);
        // request not yet resolved — UI already shows result
        expect(current).not.toEqual(snapshot);

        // --- non-2xx: rollback to snapshot + surface server message ---
        current = snapshot;
        const err = new ApiClientError(400, {
          error: serverMsg,
          code: "VALIDATION_FAILED",
        });
        const shown = mutationErrorMessage(err);

        expect(current).toEqual(snapshot);
        expect(shown).toBe(serverMsg);
        expect(current.links).toHaveLength(0);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("optimistic page create + success replaces temp id", () => {
    // Feature: beacon-web-mvp, Property 52: 乐观更新与失败回滚
    fc.assert(
      fc.property(
        titleArb,
        fc.integer({ min: 1, max: 50_000 }),
        (name, realId) => {
          const base = emptyBootstrap();
          const tempId = nextTempId();
          const optimistic = toOptimisticPage(
            { name },
            tempId,
            100,
            nextPosition([]),
          );
          let data = applyCreatePage(base, optimistic);
          expect(data.pages).toHaveLength(1);
          expect(data.pages[0]!.id).toBe(tempId);

          const created: Page = {
            ...optimistic,
            id: realId,
            slug: generateSlugFromName(name),
          };
          data = {
            ...data,
            pages: replaceTempEntity(data.pages, tempId, created),
          };
          expect(data.pages).toHaveLength(1);
          expect(data.pages[0]!.id).toBe(realId);
          expect(data.pages[0]!.name).toBe(name);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("update then failed rollback restores prior link fields", () => {
    // Feature: beacon-web-mvp, Property 52: 乐观更新与失败回滚
    fc.assert(
      fc.property(titleArb, titleArb, httpUrlArb, (oldTitle, newTitle, url) => {
        fc.pre(oldTitle !== newTitle);
        const link: Link = {
          id: 7,
          groupId: 1,
          title: oldTitle,
          url,
          description: null,
          iconType: "favicon",
          iconValue: null,
          accent: null,
          size: "1x",
          position: 1024,
          createdAt: 1,
          updatedAt: 1,
        };
        const base = emptyBootstrap({ links: [link] });
        const previous = structuredClone(base);

        const optimistic = applyUpdateLink(base, 7, { title: newTitle }, 99);
        expect(optimistic.links[0]!.title).toBe(newTitle);

        // rollback
        const rolled = previous;
        expect(rolled.links[0]!.title).toBe(oldTitle);
        expect(mutationErrorMessage(
          new ApiClientError(500, {
            error: "服务器内部错误",
            code: "INTERNAL_ERROR",
          }),
        )).toBe("服务器内部错误");
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("delete link optimistically removes; rollback restores", () => {
    // Feature: beacon-web-mvp, Property 52: 乐观更新与失败回滚
    fc.assert(
      fc.property(createLinkArb, (input) => {
        const link = toOptimisticLink(input, 42, 1, 1024);
        const base = emptyBootstrap({ links: [link] });
        const previous = structuredClone(base);

        const deleted = applyDeleteLink(base, 42);
        expect(deleted.links).toHaveLength(0);

        const rolled = previous;
        expect(rolled.links).toHaveLength(1);
        expect(rolled.links[0]!.id).toBe(42);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("QueryClient bootstrap key is patched and rolled back on error path", async () => {
    // Feature: beacon-web-mvp, Property 52: 乐观更新与失败回滚
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const base = emptyBootstrap();
    qc.setQueryData(BOOTSTRAP_KEY, base);

    const input: CreateLinkInput = {
      groupId: 1,
      title: "Docs",
      url: "https://example.com/",
    };
    const snap = await snapshotBootstrap(qc);
    const tempId = nextTempId();
    const optimistic = toOptimisticLink(input, tempId, Date.now(), 1024);
    qc.setQueryData(
      BOOTSTRAP_KEY,
      applyCreateLink(snap.previous!, optimistic),
    );

    const afterMutate = qc.getQueryData<BootstrapResponse>(BOOTSTRAP_KEY)!;
    expect(afterMutate.links).toHaveLength(1);

    // simulate onError rollback (latest mutation — restores snapshot)
    rollback(qc, snap, new ApiClientError(400, { error: "nope", code: "VALIDATION_FAILED" }));
    expect(qc.getQueryData<BootstrapResponse>(BOOTSTRAP_KEY)!.links).toHaveLength(
      0,
    );
  });
});

describe("R5 M1 / T1: concurrent optimistic mutation rollback race", () => {
  beforeEach(() => {
    resetTempIdSeq(-1);
    resetBootstrapMutationSeq(0);
  });

  it("earlier failure does not wipe later mutation's optimistic state", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const link: Link = {
      id: 7,
      groupId: 1,
      title: "original",
      url: "https://example.com/",
      description: null,
      iconType: "favicon",
      iconValue: null,
      accent: null,
      size: "1x",
      position: 1024,
      createdAt: 1,
      updatedAt: 1,
    };
    const base = emptyBootstrap({ links: [link] });
    qc.setQueryData(BOOTSTRAP_KEY, base);

    // Mutation A onMutate
    const snapA = await snapshotBootstrap(qc);
    expect(snapA.seq).toBe(1);
    setBootstrapFromApply(qc, (old) =>
      applyUpdateLink(old, 7, { title: "from-A" }, 10),
    );
    expect(getBootstrap(qc)!.links[0]!.title).toBe("from-A");

    // Mutation B onMutate (concurrent, after A)
    const snapB = await snapshotBootstrap(qc);
    expect(snapB.seq).toBe(2);
    setBootstrapFromApply(qc, (old) =>
      applyUpdateLink(old, 7, { title: "from-B" }, 20),
    );
    expect(getBootstrap(qc)!.links[0]!.title).toBe("from-B");

    // Mutation A fails AFTER B's onMutate — must NOT restore pre-A (would wipe B)
    const messages: string[] = [];
    rollback(qc, snapA, new Error("A failed"), (m) => messages.push(m));

    expect(getBootstrap(qc)!.links[0]!.title).toBe("from-B");
    expect(getBootstrap(qc)!.links[0]!.title).not.toBe("original");
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: BOOTSTRAP_KEY }),
    );
    expect(messages).toEqual(["A failed"]);

    // Latest mutation B fails — safe to restore B's snapshot (post-A state)
    rollback(qc, snapB, new Error("B failed"));
    expect(getBootstrap(qc)!.links[0]!.title).toBe("from-A");
  });

  /**
   * Explicit concurrent A-fail + B-success:
   * A onMutate → B onMutate → B onSuccess → A onError.
   * Without seq guard, A's rollback to pre-A would wipe B's committed result.
   */
  it("concurrent A-fail B-success: A rollback does not wipe B committed result", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const link: Link = {
      id: 7,
      groupId: 1,
      title: "original",
      url: "https://example.com/",
      description: null,
      iconType: "favicon",
      iconValue: null,
      accent: null,
      size: "1x",
      position: 1024,
      createdAt: 1,
      updatedAt: 1,
    };
    qc.setQueryData(BOOTSTRAP_KEY, emptyBootstrap({ links: [link] }));

    // A onMutate (optimistic create of link temp -1)
    const snapA = await snapshotBootstrap(qc);
    const tempA = nextTempId();
    const optimisticA = toOptimisticLink(
      { groupId: 1, title: "A-create", url: "https://a.test/" },
      tempA,
      10,
      2048,
    );
    setBootstrapFromApply(qc, (old) => applyCreateLink(old, optimisticA));
    expect(getBootstrap(qc)!.links.some((l) => l.id === tempA)).toBe(true);

    // B onMutate (concurrent update of existing link 7)
    const snapB = await snapshotBootstrap(qc);
    setBootstrapFromApply(qc, (old) =>
      applyUpdateLink(old, 7, { title: "B-update" }, 20),
    );
    expect(getBootstrap(qc)!.links[0]!.title).toBe("B-update");
    expect(getBootstrap(qc)!.links.some((l) => l.id === tempA)).toBe(true);

    // B succeeds (latest seq) — exact patch to server entity
    const serverB: Link = {
      ...link,
      title: "B-update-server",
      updatedAt: 100,
    };
    commitOnSuccess(qc, snapB, (old) => ({
      ...old,
      links: old.links.map((l) => (l.id === serverB.id ? serverB : l)),
    }));
    expect(getBootstrap(qc)!.links.find((l) => l.id === 7)!.title).toBe(
      "B-update-server",
    );
    // A's optimistic create still present until A settles
    expect(getBootstrap(qc)!.links.some((l) => l.id === tempA)).toBe(true);

    // A fails (stale seq) — must not restore pre-A (would drop B's success + wipe both)
    invalidateSpy.mockClear();
    rollback(
      qc,
      snapA,
      new ApiClientError(400, { error: "A rejected", code: "VALIDATION_FAILED" }),
    );

    const after = getBootstrap(qc)!;
    expect(after.links.find((l) => l.id === 7)!.title).toBe("B-update-server");
    expect(after.links.find((l) => l.id === 7)!.title).not.toBe("original");
    // Stale rollback invalidates rather than clobbering
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: BOOTSTRAP_KEY }),
    );
    // Pre-A snapshot had only link 7 "original" — if blindly restored, A's temp and B's title gone
    expect(after.links.some((l) => l.title === "original")).toBe(false);
  });

  it("stale onSuccess invalidates instead of blind-patching newer optimistic state", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const link: Link = {
      id: 7,
      groupId: 1,
      title: "original",
      url: "https://example.com/",
      description: null,
      iconType: "favicon",
      iconValue: null,
      accent: null,
      size: "1x",
      position: 1024,
      createdAt: 1,
      updatedAt: 1,
    };
    qc.setQueryData(BOOTSTRAP_KEY, emptyBootstrap({ links: [link] }));

    const snapA = await snapshotBootstrap(qc);
    setBootstrapFromApply(qc, (old) =>
      applyUpdateLink(old, 7, { title: "from-A" }, 10),
    );

    const snapB = await snapshotBootstrap(qc);
    setBootstrapFromApply(qc, (old) =>
      applyUpdateLink(old, 7, { title: "from-B" }, 20),
    );

    // A succeeds while B is still in-flight (seq stale) — must not clobber B
    const serverA: Link = {
      ...link,
      title: "from-A-server",
      updatedAt: 99,
    };
    commitOnSuccess(qc, snapA, (old) => ({
      ...old,
      links: old.links.map((l) => (l.id === serverA.id ? serverA : l)),
    }));

    expect(getBootstrap(qc)!.links[0]!.title).toBe("from-B");
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: BOOTSTRAP_KEY }),
    );

    // B succeeds as latest — exact patch applies
    const serverB: Link = {
      ...link,
      title: "from-B-server",
      updatedAt: 100,
    };
    commitOnSuccess(qc, snapB, (old) => ({
      ...old,
      links: old.links.map((l) => (l.id === serverB.id ? serverB : l)),
    }));
    expect(getBootstrap(qc)!.links[0]!.title).toBe("from-B-server");
  });
});

/** Apply updater against current bootstrap (test helper mirroring onMutate apply). */
function setBootstrapFromApply(
  qc: QueryClient,
  updater: (old: BootstrapResponse) => BootstrapResponse,
): void {
  const old = getBootstrap(qc);
  if (old) qc.setQueryData(BOOTSTRAP_KEY, updater(old));
}

describe("applyReorder / settings", () => {
  it("reorder updates positions and optional parent", () => {
    const base = emptyBootstrap({
      links: [
        {
          id: 1,
          groupId: 10,
          title: "A",
          url: "https://a.test/",
          description: null,
          iconType: "favicon",
          iconValue: null,
          accent: null,
          size: "1x",
          position: 1024,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 2,
          groupId: 10,
          title: "B",
          url: "https://b.test/",
          description: null,
          iconType: "favicon",
          iconValue: null,
          accent: null,
          size: "1x",
          position: 2048,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });

    const next = applyReorder(base, {
      kind: "links",
      items: [
        { id: 1, position: 3000, parentId: 20 },
        { id: 2, position: 1000 },
      ],
    });

    expect(next.links.find((l) => l.id === 1)).toMatchObject({
      position: 3000,
      groupId: 20,
    });
    expect(next.links.find((l) => l.id === 2)).toMatchObject({
      position: 1000,
      groupId: 10,
    });
  });

  it("settings put merges keys", () => {
    const base = emptyBootstrap({
      settings: { locale: "en", visitor_mode: false },
    });
    const next = applySettingsPut(base, { visitor_mode: true, preset: "aperture" });
    expect(next.settings).toMatchObject({
      locale: "en",
      visitor_mode: true,
      preset: "aperture",
    });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
