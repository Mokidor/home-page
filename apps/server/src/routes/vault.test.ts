/**
 * Hidden group vault route tests:
 * - Default passphrase "888" unlock initializes hidden group cleanly
 * - Wrong passphrase returns `{ unlocked: false }` without leaking hidden data
 * - Hidden vault page, group, links, and passphrase NEVER leak in bootstrap or export
 * - Admin GET/PUT /api/vault/config updates passphrase, group name, enabled toggle, and resets default
 * - Guests are rejected (401) from /api/vault/config
 */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_VAULT_GROUP_NAME,
  DEFAULT_VAULT_PASSPHRASE,
  SERVER_SETTINGS_KEYS,
  VAULT_PAGE_SLUG,
  vaultPassphraseDigest,
  type BootstrapResponse,
  type VaultConfigResponse,
  type VaultMetaResponse,
  type VaultUnlockResponse,
} from "@beacon/shared";

import { createTestApp } from "../test/fixture";

const ORIGIN_HEADERS = {
  Origin: "http://localhost",
  "Content-Type": "application/json",
} as const;

const VALID_PASSWORD = "password-vault-12";

function extractCookiePair(res: Response): string {
  const anyHeaders = res.headers as Headers & { getSetCookie?: () => string[] };
  const raw =
    typeof anyHeaders.getSetCookie === "function"
      ? (anyHeaders.getSetCookie()[0] ?? "")
      : (res.headers.get("set-cookie") ?? "");
  return raw.split(";")[0] ?? "";
}

async function setupAdmin(
  app: Awaited<ReturnType<typeof createTestApp>>["app"],
): Promise<string> {
  const res = await app.request("http://localhost/api/auth/setup", {
    method: "POST",
    headers: ORIGIN_HEADERS,
    body: JSON.stringify({ password: VALID_PASSWORD, visitor_mode: true }),
  });
  expect(res.status).toBe(200);
  return extractCookiePair(res);
}

describe("Hidden group vault routes (/api/vault)", () => {
  it("exposes non-secret digest on /api/vault/meta and unlocks with default 888", async () => {
    const { app, close } = await createTestApp();
    try {
      await setupAdmin(app);

      const metaRes = await app.request("http://localhost/api/vault/meta");
      expect(metaRes.status).toBe(200);
      const meta = (await metaRes.json()) as VaultMetaResponse;
      expect(meta).toEqual({
        enabled: true,
        digest: vaultPassphraseDigest(DEFAULT_VAULT_PASSPHRASE),
      });

      const wrongRes = await app.request("http://localhost/api/vault/unlock", {
        method: "POST",
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ passphrase: "wrong" }),
      });
      expect(wrongRes.status).toBe(200);
      expect(await wrongRes.json()).toEqual({ unlocked: false });

      const unlockRes = await app.request("http://localhost/api/vault/unlock", {
        method: "POST",
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ passphrase: DEFAULT_VAULT_PASSPHRASE }),
      });
      expect(unlockRes.status).toBe(200);
      const body = (await unlockRes.json()) as VaultUnlockResponse;
      expect(body.unlocked).toBe(true);
      expect(body.group?.name).toBe(DEFAULT_VAULT_GROUP_NAME);
      expect(body.links).toEqual([]);
    } finally {
      await close();
    }
  });

  it("hides vault page, group, links, and passphrase from /api/bootstrap and /api/export", async () => {
    const { app, close } = await createTestApp();
    try {
      const cookie = await setupAdmin(app);

      // Unlock to initialize hidden vault group, then add a hidden link.
      const unlock1 = (await (
        await app.request("http://localhost/api/vault/unlock", {
          method: "POST",
          headers: { ...ORIGIN_HEADERS, Cookie: cookie },
          body: JSON.stringify({ passphrase: DEFAULT_VAULT_PASSPHRASE }),
        })
      ).json()) as VaultUnlockResponse;
      expect(unlock1.unlocked).toBe(true);
      const groupId = unlock1.group!.id;

      const linkRes = await app.request("http://localhost/api/links", {
        method: "POST",
        headers: { ...ORIGIN_HEADERS, Cookie: cookie },
        body: JSON.stringify({
          groupId,
          title: "Secret Bookmark",
          url: "https://example.org/private",
        }),
      });
      expect(linkRes.status).toBe(201);

      // Verify unlock returns the newly added link.
      const unlock2 = (await (
        await app.request("http://localhost/api/vault/unlock", {
          method: "POST",
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ passphrase: DEFAULT_VAULT_PASSPHRASE }),
        })
      ).json()) as VaultUnlockResponse;
      expect(unlock2.links?.map((l) => l.title)).toEqual(["Secret Bookmark"]);

      // Admin bootstrap must NOT expose the hidden page, group, link, or passphrase.
      const bootRes = await app.request("http://localhost/api/bootstrap", {
        headers: { Cookie: cookie },
      });
      expect(bootRes.status).toBe(200);
      const boot = (await bootRes.json()) as BootstrapResponse;
      expect(boot.pages.some((p) => p.slug === VAULT_PAGE_SLUG)).toBe(false);
      expect(boot.groups.some((g) => g.id === groupId)).toBe(false);
      expect(boot.links.some((l) => l.title === "Secret Bookmark")).toBe(false);
      expect(SERVER_SETTINGS_KEYS.VAULT_PASSPHRASE in boot.settings).toBe(false);

      // Export must NOT expose the hidden page, group, link, or passphrase either.
      const expRes = await app.request("http://localhost/api/export", {
        headers: { Cookie: cookie },
      });
      expect(expRes.status).toBe(200);
      const expText = await expRes.text();
      expect(expText).not.toContain(VAULT_PAGE_SLUG);
      expect(expText).not.toContain("Secret Bookmark");
      expect(expText).not.toContain(SERVER_SETTINGS_KEYS.VAULT_PASSPHRASE);

      // Probing PATCH or DELETE on the hidden vault backing page ID returns 404.
      const vaultPageId = unlock1.group!.pageId;
      const patchVaultPage = await app.request(
        `http://localhost/api/pages/${vaultPageId}`,
        {
          method: "PATCH",
          headers: { ...ORIGIN_HEADERS, Cookie: cookie },
          body: JSON.stringify({ slug: "exposed-vault", isPrivate: false }),
        },
      );
      expect(patchVaultPage.status).toBe(404);

      const deleteVaultPage = await app.request(
        `http://localhost/api/pages/${vaultPageId}`,
        {
          method: "DELETE",
          headers: { Origin: "http://localhost", Cookie: cookie },
        },
      );
      expect(deleteVaultPage.status).toBe(404);
    } finally {
      await close();
    }
  });

  it("allows admin to customize passphrase, rename group, disable entry, and reset default", async () => {
    const { app, close } = await createTestApp();
    try {
      const cookie = await setupAdmin(app);

      // Guest cannot read or modify /api/vault/config.
      const guestGet = await app.request("http://localhost/api/vault/config");
      expect(guestGet.status).toBe(401);
      const guestPut = await app.request("http://localhost/api/vault/config", {
        method: "PUT",
        headers: ORIGIN_HEADERS,
        body: JSON.stringify({ passphrase: "999" }),
      });
      expect(guestPut.status).toBe(401);

      // Admin updates passphrase & group name.
      const putRes = await app.request("http://localhost/api/vault/config", {
        method: "PUT",
        headers: { ...ORIGIN_HEADERS, Cookie: cookie },
        body: JSON.stringify({
          passphrase: "my-secret-code",
          groupName: "专属收藏",
        }),
      });
      expect(putRes.status).toBe(200);
      const cfg = (await putRes.json()) as VaultConfigResponse;
      expect(cfg.enabled).toBe(true);
      expect(cfg.hasCustomPassphrase).toBe(true);
      expect(cfg.groupName).toBe("专属收藏");
      expect(cfg.meta.digest).toBe(vaultPassphraseDigest("my-secret-code"));

      // Old default "888" no longer unlocks; new custom passphrase unlocks with updated name.
      const oldUnlock = (await (
        await app.request("http://localhost/api/vault/unlock", {
          method: "POST",
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ passphrase: DEFAULT_VAULT_PASSPHRASE }),
        })
      ).json()) as VaultUnlockResponse;
      expect(oldUnlock.unlocked).toBe(false);

      const newUnlock = (await (
        await app.request("http://localhost/api/vault/unlock", {
          method: "POST",
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ passphrase: "my-secret-code" }),
        })
      ).json()) as VaultUnlockResponse;
      expect(newUnlock.unlocked).toBe(true);
      expect(newUnlock.group?.name).toBe("专属收藏");

      // Disabling stops unlocking and clears meta digest.
      const disableRes = await app.request("http://localhost/api/vault/config", {
        method: "PUT",
        headers: { ...ORIGIN_HEADERS, Cookie: cookie },
        body: JSON.stringify({ enabled: false }),
      });
      expect(disableRes.status).toBe(200);
      const disabledCfg = (await disableRes.json()) as VaultConfigResponse;
      expect(disabledCfg.enabled).toBe(false);
      expect(disabledCfg.meta).toEqual({ enabled: false, digest: null });

      const blockedUnlock = (await (
        await app.request("http://localhost/api/vault/unlock", {
          method: "POST",
          headers: ORIGIN_HEADERS,
          body: JSON.stringify({ passphrase: "my-secret-code" }),
        })
      ).json()) as VaultUnlockResponse;
      expect(blockedUnlock.unlocked).toBe(false);

      // Re-enable and reset passphrase to default "888".
      const resetRes = await app.request("http://localhost/api/vault/config", {
        method: "PUT",
        headers: { ...ORIGIN_HEADERS, Cookie: cookie },
        body: JSON.stringify({ enabled: true, passphrase: null }),
      });
      expect(resetRes.status).toBe(200);
      const resetCfg = (await resetRes.json()) as VaultConfigResponse;
      expect(resetCfg.hasCustomPassphrase).toBe(false);
      expect(resetCfg.meta.digest).toBe(
        vaultPassphraseDigest(DEFAULT_VAULT_PASSPHRASE),
      );
    } finally {
      await close();
    }
  });
});
