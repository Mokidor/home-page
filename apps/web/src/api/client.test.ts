import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiClientError, apiClient, parseApiErrorBody } from "./client";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("parseApiErrorBody", () => {
  it("parses a well-formed ApiError body with issues", () => {
    const body = parseApiErrorBody(
      {
        error: "Invalid input",
        code: "VALIDATION_FAILED",
        issues: [{ path: "slug", message: "required" }],
      },
      "Bad Request",
    );

    expect(body).toEqual({
      error: "Invalid input",
      code: "VALIDATION_FAILED",
      issues: [{ path: "slug", message: "required" }],
    });
  });

  it("falls back for non-object bodies and unknown codes", () => {
    expect(parseApiErrorBody(null, "Server Error")).toEqual({
      error: "Server Error",
      code: "INTERNAL_ERROR",
    });

    expect(parseApiErrorBody({ error: "x", code: "NOT_A_REAL_CODE" }, "fallback")).toEqual({
      error: "x",
      code: "INTERNAL_ERROR",
    });

    expect(parseApiErrorBody({ code: "NOT_FOUND" }, "Not Found")).toEqual({
      error: "Not Found",
      code: "NOT_FOUND",
    });
  });
});

describe("apiClient credentials + error parse", () => {
  it("sends credentials: include on GET", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.get<{ ok: boolean }>("/api/bootstrap");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/bootstrap",
      expect.objectContaining({
        credentials: "include",
        method: "GET",
      }),
    );
  });

  it("sends credentials: include and JSON body on POST", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ id: 1 }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await apiClient.post<{ id: number }>("/api/links", { title: "a" });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/links",
      expect.objectContaining({
        credentials: "include",
        method: "POST",
        body: JSON.stringify({ title: "a" }),
      }),
    );
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init).toBeDefined();
    const headers = new Headers(init?.headers);
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("throws ApiClientError with parsed body on non-2xx", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: "Unauthorized",
          code: "UNAUTHORIZED",
        }),
        { status: 401, statusText: "Unauthorized", headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiClient.get("/api/bootstrap")).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(ApiClientError);
      const e = err as ApiClientError;
      expect(e.status).toBe(401);
      expect(e.body).toEqual({ error: "Unauthorized", code: "UNAUTHORIZED" });
      expect(e.message).toBe("Unauthorized");
      return true;
    });
  });

  it("throws INTERNAL_ERROR when error body is not JSON", async () => {
    const fetchMock = vi.fn(
      async () => new Response("plain text failure", { status: 500, statusText: "Internal Server Error" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiClient.get("/api/bootstrap")).rejects.toMatchObject({
      status: 500,
      body: { error: "Internal Server Error", code: "INTERNAL_ERROR" },
    });
  });
});
