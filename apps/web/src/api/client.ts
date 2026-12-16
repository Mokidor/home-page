import type { ApiError, ErrorCode } from "@beacon/shared";
import { ErrorCode as ErrorCodeValues } from "@beacon/shared";

const ERROR_CODE_SET = new Set<string>(Object.values(ErrorCodeValues));

export class ApiClientError extends Error {
  readonly status: number;
  readonly body: ApiError;

  constructor(status: number, body: ApiError) {
    super(body.error);
    this.name = "ApiClientError";
    this.status = status;
    this.body = body;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parse a failed response body into a structured ApiError (design.md §3.4 / §8.1). */
export function parseApiErrorBody(data: unknown, fallbackStatusText: string): ApiError {
  if (isRecord(data)) {
    const error =
      typeof data.error === "string" && data.error.length > 0
        ? data.error
        : fallbackStatusText || "Request failed";
    const codeRaw = typeof data.code === "string" ? data.code : "INTERNAL_ERROR";
    const code = (ERROR_CODE_SET.has(codeRaw) ? codeRaw : "INTERNAL_ERROR") as ErrorCode;

    let issues: ApiError["issues"];
    if (Array.isArray(data.issues)) {
      issues = data.issues
        .filter(isRecord)
        .map((item) => ({
          path: typeof item.path === "string" ? item.path : "",
          message: typeof item.message === "string" ? item.message : "",
        }))
        .filter((item) => item.path.length > 0 || item.message.length > 0);
      if (issues.length === 0) issues = undefined;
    }

    return issues ? { error, code, issues } : { error, code };
  }

  return {
    error: fallbackStatusText || "Request failed",
    code: "INTERNAL_ERROR",
  };
}

async function readErrorBody(res: Response): Promise<ApiError> {
  const fallback = res.statusText || "Request failed";
  try {
    const data: unknown = await res.json();
    return parseApiErrorBody(data, fallback);
  } catch {
    return { error: fallback, code: "INTERNAL_ERROR" };
  }
}

export type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  /** When true, do not set Content-Type (e.g. FormData). Default false for JSON bodies. */
  rawBody?: boolean;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, rawBody, headers: initHeaders, ...rest } = options;

  const headers = new Headers(initHeaders);
  let serialized: BodyInit | undefined;

  if (body !== undefined) {
    if (rawBody) {
      serialized = body as BodyInit;
    } else {
      if (!headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      serialized = JSON.stringify(body);
    }
  }

  const res = await fetch(path, {
    ...rest,
    headers,
    body: serialized,
    credentials: "include",
  });

  if (!res.ok) {
    const apiError = await readErrorBody(res);
    throw new ApiClientError(res.status, apiError);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  if (!text) {
    return undefined as T;
  }

  return JSON.parse(text) as T;
}

export const apiClient = {
  get<T>(path: string, init?: Omit<RequestOptions, "body" | "method">): Promise<T> {
    return request<T>(path, { ...init, method: "GET" });
  },

  post<T>(path: string, body?: unknown, init?: Omit<RequestOptions, "body" | "method">): Promise<T> {
    return request<T>(path, { ...init, method: "POST", body });
  },

  patch<T>(path: string, body?: unknown, init?: Omit<RequestOptions, "body" | "method">): Promise<T> {
    return request<T>(path, { ...init, method: "PATCH", body });
  },

  put<T>(path: string, body?: unknown, init?: Omit<RequestOptions, "body" | "method">): Promise<T> {
    return request<T>(path, { ...init, method: "PUT", body });
  },

  delete<T>(path: string, init?: Omit<RequestOptions, "body" | "method">): Promise<T> {
    return request<T>(path, { ...init, method: "DELETE" });
  },
};
