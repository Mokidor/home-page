/**
 * Auth API helpers using shared schemas + fetch credentials.
 * Login path captures Retry-After for lockout UI (R9 AC4).
 */

import type {
  AuthSuccessResponse,
  LoginRequest,
  SessionResponse,
  SetupRequest,
} from "@beacon/shared";
import {
  authSuccessResponseSchema,
  loginRequestSchema,
  sessionResponseSchema,
  setupRequestSchema,
} from "@beacon/shared";

import { ApiClientError, apiClient, parseApiErrorBody } from "../../api/client";
import { LoginApiError, parseRetryAfterSeconds } from "./login-errors";

export async function postSetup(input: SetupRequest): Promise<AuthSuccessResponse> {
  const parsed = setupRequestSchema.parse(input);
  const result = await apiClient.post<AuthSuccessResponse>("/api/auth/setup", parsed);
  return authSuccessResponseSchema.parse(result);
}

/**
 * POST /api/auth/login — uses fetch so Retry-After is available on 429.
 */
export async function postLogin(input: LoginRequest): Promise<AuthSuccessResponse> {
  const parsed = loginRequestSchema.parse(input);

  const res = await fetch("/api/auth/login", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed),
  });

  if (!res.ok) {
    let body: { error: string; code: string };
    try {
      const data: unknown = await res.json();
      const parsedBody = parseApiErrorBody(data, res.statusText || "Request failed");
      body = { error: parsedBody.error, code: parsedBody.code };
    } catch {
      body = {
        error: res.statusText || "Request failed",
        code: "INTERNAL_ERROR",
      };
    }
    const retryAfter = parseRetryAfterSeconds(res.headers.get("Retry-After"));
    throw new LoginApiError(res.status, body, retryAfter);
  }

  if (res.status === 204) {
    return { ok: true as const };
  }

  const text = await res.text();
  if (!text) {
    return { ok: true as const };
  }

  return authSuccessResponseSchema.parse(JSON.parse(text) as unknown);
}

export async function postLogout(): Promise<AuthSuccessResponse> {
  const result = await apiClient.post<AuthSuccessResponse>("/api/auth/logout");
  return authSuccessResponseSchema.parse(result);
}

export async function getSession(): Promise<SessionResponse> {
  const result = await apiClient.get<SessionResponse>("/api/auth/session");
  return sessionResponseSchema.parse(result);
}

/** Re-export for callers that catch login failures. */
export { LoginApiError, ApiClientError };
