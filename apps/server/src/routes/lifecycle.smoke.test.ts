/**
 * G4 — API lifecycle smoke (setup → login → CRUD → reorder → guest 401).
 * In-memory createTestApp only; no worker / process spawn.
 */

import { describe, expect, it } from "vitest";
import {
  bootstrapResponseSchema,
  ErrorCode,
  groupResponseSchema,
  linkResponseSchema,
  pageResponseSchema,
} from "@beacon/shared";

import { SESSION_COOKIE_NAME } from "../lib/session";
import { createTestApp } from "../test/fixture";

const HOST = "localhost";
const ORIGIN = `http://${HOST}`;
const VALID_PASSWORD = "lifecycle-smoke-password-ok";

const JSON_HEADERS = {
  Host: HOST,
  Origin: ORIGIN,
  "Content-Type": "application/json",
} as const;

function getSetCookie(res: Response): string | null {
  const anyHeaders = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof anyHeaders.getSetCookie === "function") {
    const list = anyHeaders.getSetCookie();
    const hit = list.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
    return hit ?? list[0] ?? null;
  }
  return res.headers.get("set-cookie");
}

function extractSessionToken(setCookie: string | null): string | undefined {
  if (!setCookie) return undefined;
  const m = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  return m?.[1] && m[1].length > 0 ? m[1] : undefined;
}

function authHeaders(token: string): Record<string, string> {
  return {
    ...JSON_HEADERS,
    Cookie: `${SESSION_COOKIE_NAME}=${token}`,
  };
}

describe("API lifecycle smoke (G4)", () => {
  it("setup → login → create page/group/links → bootstrap → reorder → guest 401", async () => {
    const ctx = await createTestApp({ skipSeed: true });
    try {
      // 1. setup password
      const setupRes = await ctx.app.request(`${ORIGIN}/api/auth/setup`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ password: VALID_PASSWORD, visitor_mode: true }),
      });
      expect(setupRes.status).toBe(200);
      expect((await setupRes.json() as { ok: boolean }).ok).toBe(true);

      // 2. login (fresh session after setup cookie)
      const loginRes = await ctx.app.request(`${ORIGIN}/api/auth/login`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ password: VALID_PASSWORD }),
      });
      expect(loginRes.status).toBe(200);
      const token = extractSessionToken(getSetCookie(loginRes));
      expect(token).toBeTruthy();
      const headers = authHeaders(token!);

      // 3. create page / group / links
      const pageRes = await ctx.app.request(`${ORIGIN}/api/pages`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: "Lifecycle",
          slug: "lifecycle",
          isPrivate: false,
        }),
      });
      expect(pageRes.status).toBe(201);
      const page = pageResponseSchema.parse(await pageRes.json());
      expect(page.slug).toBe("lifecycle");

      const groupRes = await ctx.app.request(`${ORIGIN}/api/groups`, {
        method: "POST",
        headers,
        body: JSON.stringify({ pageId: page.id, name: "Primary" }),
      });
      expect(groupRes.status).toBe(201);
      const group = groupResponseSchema.parse(await groupRes.json());
      expect(group.pageId).toBe(page.id);

      const linkARes = await ctx.app.request(`${ORIGIN}/api/links`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          groupId: group.id,
          title: "Alpha",
          url: "https://alpha.example/",
        }),
      });
      expect(linkARes.status).toBe(201);
      const linkA = linkResponseSchema.parse(await linkARes.json());

      const linkBRes = await ctx.app.request(`${ORIGIN}/api/links`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          groupId: group.id,
          title: "Beta",
          url: "https://beta.example/",
        }),
      });
      expect(linkBRes.status).toBe(201);
      const linkB = linkResponseSchema.parse(await linkBRes.json());

      expect(linkA.position).toBeLessThan(linkB.position);

      // 4. bootstrap sees created entities (authenticated)
      const bootRes = await ctx.app.request(`${ORIGIN}/api/bootstrap`, {
        method: "GET",
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
      });
      expect(bootRes.status).toBe(200);
      const boot = bootstrapResponseSchema.parse(await bootRes.json());
      expect(boot.authenticated).toBe(true);
      expect(boot.initialized).toBe(true);
      expect(boot.pages.some((p) => p.id === page.id && p.slug === "lifecycle")).toBe(
        true
      );
      expect(boot.groups.some((g) => g.id === group.id && g.pageId === page.id)).toBe(
        true
      );
      const bootLinks = boot.links.filter((l) => l.groupId === group.id);
      expect(bootLinks.map((l) => l.id).sort()).toEqual(
        [linkA.id, linkB.id].sort()
      );

      // 5. reorder links (swap positions)
      const reorderRes = await ctx.app.request(`${ORIGIN}/api/reorder`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          kind: "links",
          items: [
            { id: linkA.id, position: linkB.position },
            { id: linkB.id, position: linkA.position },
          ],
        }),
      });
      expect(reorderRes.status).toBe(200);

      const bootAfter = bootstrapResponseSchema.parse(
        await (
          await ctx.app.request(`${ORIGIN}/api/bootstrap`, {
            method: "GET",
            headers: { Cookie: `${SESSION_COOKIE_NAME}=${token}` },
          })
        ).json()
      );
      const afterA = bootAfter.links.find((l) => l.id === linkA.id)!;
      const afterB = bootAfter.links.find((l) => l.id === linkB.id)!;
      expect(afterA.position).toBe(linkB.position);
      expect(afterB.position).toBe(linkA.position);
      expect(afterA.position).toBeGreaterThan(afterB.position);

      // 6. guest write rejected 401
      const guestWrite = await ctx.app.request(`${ORIGIN}/api/pages`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: "Hijack", slug: "hijack" }),
      });
      expect(guestWrite.status).toBe(401);
      const guestBody = (await guestWrite.json()) as { code: string };
      expect(guestBody.code).toBe(ErrorCode.UNAUTHORIZED);
    } finally {
      ctx.close();
    }
  });
});
