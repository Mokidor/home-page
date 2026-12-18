import { describe, expect, it } from "vitest";
import { ErrorCode } from "@beacon/shared";

import { createSession, SESSION_COOKIE_NAME } from "../lib/session";
import { createTestApp } from "../test/fixture";

const HOST = "localhost";
const ORIGIN = `http://${HOST}`;

function adminHeaders(token: string) {
  return {
    Host: HOST,
    Origin: ORIGIN,
    "Content-Type": "application/json",
    Cookie: `${SESSION_COOKIE_NAME}=${token}`,
  };
}

describe("admin /api/weather/config & secret isolation", () => {
  it("blocks unauthenticated reads and writes with 401", async () => {
    const ctx = await createTestApp();
    try {
      const getRes = await ctx.app.request("/api/weather/config", {
        headers: { Host: HOST },
      });
      expect(getRes.status).toBe(401);

      const putRes = await ctx.app.request("/api/weather/config", {
        method: "PUT",
        headers: { Host: HOST, Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ caiyunToken: "secret-123" }),
      });
      expect(putRes.status).toBe(401);
    } finally {
      ctx.close();
    }
  });

  it("saves Caiyun & QWeather keys in DB, defaults to Caiyun, and never leaks secrets", async () => {
    const ctx = await createTestApp();
    try {
      const { token } = await createSession(ctx.db, ctx.now());
      const caiyunSecret = "cy-super-secret-token-999";
      const qweatherSecret = "qw-super-secret-key-888";

      // Save Caiyun token -> defaults automatically to caiyun.
      const saveCy = await ctx.app.request("/api/weather/config", {
        method: "PUT",
        headers: adminHeaders(token),
        body: JSON.stringify({ caiyunToken: caiyunSecret }),
      });
      expect(saveCy.status).toBe(200);
      const cyBody = await saveCy.json();
      expect(cyBody).toMatchObject({
        defaultProvider: "caiyun",
        providers: ["open-meteo", "caiyun"],
        caiyun: { configured: true, source: "settings" },
        qweather: { configured: false, source: "none" },
      });
      expect(JSON.stringify(cyBody)).not.toContain(caiyunSecret);

      // Save QWeather key + custom host and switch defaultProvider.
      const saveQw = await ctx.app.request("/api/weather/config", {
        method: "PUT",
        headers: adminHeaders(token),
        body: JSON.stringify({
          defaultProvider: "qweather",
          qweatherKey: qweatherSecret,
          qweatherHost: "abc.re.qweatherapi.com",
        }),
      });
      expect(saveQw.status).toBe(200);
      const qwBody = await saveQw.json();
      expect(qwBody).toMatchObject({
        defaultProvider: "qweather",
        providers: ["open-meteo", "caiyun", "qweather"],
        qweather: { configured: true, source: "settings", host: "abc.re.qweatherapi.com" },
      });
      expect(JSON.stringify(qwBody)).not.toContain(qweatherSecret);

      // Reject private/loopback QWeather host (SSRF protection).
      const badHost = await ctx.app.request("/api/weather/config", {
        method: "PUT",
        headers: adminHeaders(token),
        body: JSON.stringify({ qweatherHost: "127.0.0.1" }),
      });
      expect(badHost.status).toBe(400);
      expect(await badHost.json()).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });

      // Secrets must NEVER leak in bootstrap, settings, export, or public /providers.
      for (const path of [
        "/api/bootstrap",
        "/api/settings",
        "/api/export",
        "/api/weather/providers",
      ]) {
        const res = await ctx.app.request(path, {
          headers: adminHeaders(token),
        });
        expect(res.status, path).toBe(200);
        const text = await res.text();
        expect(text, `${path} must not contain Caiyun secret`).not.toContain(caiyunSecret);
        expect(text, `${path} must not contain QWeather secret`).not.toContain(qweatherSecret);
      }

      // Clearing Caiyun token removes it cleanly from DB.
      const clearCy = await ctx.app.request("/api/weather/config", {
        method: "PUT",
        headers: adminHeaders(token),
        body: JSON.stringify({ caiyunToken: null }),
      });
      expect(clearCy.status).toBe(200);
      expect(await clearCy.json()).toMatchObject({
        caiyun: { configured: false, source: "none" },
      });
    } finally {
      ctx.close();
    }
  });
});
