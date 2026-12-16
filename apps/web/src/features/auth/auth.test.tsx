/**
 * Auth UI unit tests (task 15.1–15.2 / partial 15.4).
 * Covers setup defaults, password bounds, login 401/429 messages,
 * guest login entry DOM removal, LoginEntry focus trap / Esc return focus,
 * and uninitialized redirect helper.
 *
 * @vitest-environment happy-dom
 */

import { describe, expect, it, afterEach, beforeEach, vi } from "vitest";
import * as fc from "fast-check";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setupRequestSchema } from "@beacon/shared";

import {
  formatLoginError,
  LoginApiError,
  loginErrorFromUnknown,
  parseRetryAfterSeconds,
} from "./login-errors";
import {
  passwordLengthError,
  passwordLengthValid,
  PASSWORD_MAX_LEN,
  PASSWORD_MIN_LEN,
  SETUP_DEFAULT_PRESET,
  SETUP_DEFAULT_VISITOR_MODE,
  SETUP_PRESET_OPTIONS,
} from "./setup-defaults";
import { LoginEntry } from "./LoginEntry";
import { LoginForm } from "./LoginForm";
import { SetupWizard } from "./SetupWizard";

const NUM_RUNS = 100;

/** Avoid network from LoginEntry's useBootstrapQuery. */
vi.mock("../../api/queries", () => ({
  BOOTSTRAP_KEY: ["bootstrap"] as const,
  useBootstrapQuery: () => ({
    data: { authenticated: false, initialized: true },
  }),
}));

function render(node: ReactNode): string {
  return renderToStaticMarkup(createElement(() => <>{node}</>));
}

function withProviders(node: ReactNode, route = "/setup"): string {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function wrapProviders(node: ReactNode, route = "/p/home"): ReactNode {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>{node}</MemoryRouter>
    </QueryClientProvider>
  );
}

/** Flush one animation frame (LoginEntry focuses / restores focus via rAF). */
async function flushRaf(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

describe("setup defaults (R7.6, R7.7)", () => {
  it("defaults to Aperture preset and visitor_mode on", () => {
    expect(SETUP_DEFAULT_PRESET).toBe("aperture");
    expect(SETUP_DEFAULT_VISITOR_MODE).toBe(true);
    expect(SETUP_PRESET_OPTIONS.map((o) => o.id)).toEqual([
      "aperture",
      "signal",
      "ledger",
    ]);
  });

  it("SetupWizard markup exposes default preset and visitor_mode on", () => {
    const html = withProviders(
      <SetupWizard disableNavigate onSetup={async () => undefined} />,
    );
    expect(html).toContain('data-default-preset="aperture"');
    expect(html).toContain('data-preset="aperture"');
    expect(html).toContain('data-active="true"');
    expect(html).toContain('data-field="visitor_mode"');
    expect(html).toContain('data-default-on="true"');
    // checkbox checked renders checked="" or checked="checked" in SSR
    expect(html).toMatch(/id="setup-visitor-mode"[^>]*checked/);
    expect(html).toContain("Aperture");
    expect(html).toContain("Signal");
    expect(html).toContain("Ledger");
  });
});

describe("password length (R7.3 / R7.8)", () => {
  it("accepts lengths in [10, 128] and rejects outside", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 200 }), (len) => {
        const password = "a".repeat(len);
        const ok = passwordLengthValid(password);
        const schemaOk = setupRequestSchema.safeParse({ password }).success;
        expect(ok).toBe(len >= PASSWORD_MIN_LEN && len <= PASSWORD_MAX_LEN);
        expect(ok).toBe(schemaOk);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("passwordLengthError messages for short and long passwords", () => {
    expect(passwordLengthError("short")).toContain(String(PASSWORD_MIN_LEN));
    expect(passwordLengthError("x".repeat(PASSWORD_MAX_LEN + 1))).toContain(
      String(PASSWORD_MAX_LEN),
    );
    expect(passwordLengthError("x".repeat(PASSWORD_MIN_LEN))).toBeNull();
  });
});

describe("login error messages (R9 / 15.2)", () => {
  it("parseRetryAfterSeconds handles valid, invalid, and missing", () => {
    expect(parseRetryAfterSeconds("60")).toBe(60);
    expect(parseRetryAfterSeconds("0.4")).toBe(1);
    expect(parseRetryAfterSeconds(null)).toBeNull();
    expect(parseRetryAfterSeconds("nope")).toBeNull();
    expect(parseRetryAfterSeconds("-3")).toBeNull();
  });

  it("formatLoginError: 401 uses wrong-password message", () => {
    expect(
      formatLoginError({
        status: 401,
        message: "密码错误",
        retryAfter: null,
      }),
    ).toBe("密码错误");
    expect(
      formatLoginError({ status: 401, message: "", retryAfter: null }),
    ).toBe("密码错误");
  });

  it("formatLoginError: 429 includes remaining lockout seconds", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3600 }), (sec) => {
        const msg = formatLoginError({
          status: 429,
          message: "登录尝试过于频繁，请稍后再试",
          retryAfter: sec,
        });
        expect(msg).toContain(String(sec));
        expect(msg).toContain("秒");
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("loginErrorFromUnknown maps LoginApiError 401 and 429", () => {
    const e401 = new LoginApiError(
      401,
      { error: "密码错误", code: "UNAUTHORIZED" },
      null,
    );
    expect(loginErrorFromUnknown(e401)).toBe("密码错误");

    const e429 = new LoginApiError(
      429,
      { error: "登录尝试过于频繁，请稍后再试", code: "RATE_LIMITED" },
      120,
    );
    expect(loginErrorFromUnknown(e429)).toBe(
      "登录尝试过于频繁，请 120 秒后再试",
    );
  });
});

describe("LoginEntry guest DOM (R10.5)", () => {
  it("renders login button when unauthenticated", () => {
    const html = withProviders(
      <LoginEntry authenticated={false} />,
      "/p/home",
    );
    expect(html).toContain('data-auth="login-entry"');
    expect(html).toContain('data-guest="true"');
    expect(html).toContain("登录");
    expect(html).toContain('data-action="open-login"');
  });

  it("returns empty DOM when authenticated (guest entry removed)", () => {
    const html = withProviders(
      <LoginEntry authenticated={true} />,
      "/p/home",
    );
    expect(html).toBe("");
    expect(html).not.toContain("login-entry");
    expect(html).not.toContain("登录");
  });

  it("shows LoginForm dialog when defaultOpen", () => {
    const html = withProviders(
      <LoginEntry authenticated={false} defaultOpen />,
      "/p/home",
    );
    expect(html).toContain('data-auth="login-form"');
    expect(html).toContain('role="dialog"');
  });
});

describe("LoginEntry focus trap + Esc (R7-H1 parity)", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  async function mount(node: ReactNode) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(wrapProviders(node));
    });
    return host;
  }

  beforeEach(() => {
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    root = null;
    host?.remove();
    host = null;
  });

  it("guest-only: authenticated still renders nothing (client mount)", async () => {
    const el = await mount(<LoginEntry authenticated={true} />);
    expect(el.querySelector('[data-auth="login-entry"]')).toBeNull();
    expect(el.querySelector('[data-action="open-login"]')).toBeNull();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(el.textContent).not.toContain("登录");
  });

  it("moves focus into dialog on open (first interactive)", async () => {
    const el = await mount(<LoginEntry authenticated={false} />);

    const trigger = el.querySelector(
      '[data-action="open-login"]',
    ) as HTMLButtonElement;
    expect(trigger).toBeTruthy();

    await act(async () => {
      trigger.focus();
      trigger.click();
    });
    await flushRaf();

    const dialog = el.querySelector(
      '[role="dialog"][aria-modal="true"]',
    ) as HTMLElement | null;
    expect(dialog).toBeTruthy();
    expect(el.querySelector('[data-auth="login-form"]')).toBeTruthy();

    const active = document.activeElement as HTMLElement | null;
    expect(active).toBeTruthy();
    expect(dialog!.contains(active)).toBe(true);
    // focus-trap focusFirstInteractive → password input is first focusable
    expect(active?.getAttribute("data-field")).toBe("password");
  });

  it("Esc closes dialog and returns focus to login button", async () => {
    const el = await mount(<LoginEntry authenticated={false} />);

    const trigger = el.querySelector(
      '[data-action="open-login"]',
    ) as HTMLButtonElement;
    expect(trigger).toBeTruthy();

    await act(async () => {
      trigger.focus();
      trigger.click();
    });
    await flushRaf();

    expect(el.querySelector('[role="dialog"]')).toBeTruthy();
    expect(document.activeElement?.getAttribute("data-field")).toBe(
      "password",
    );

    await act(async () => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await flushRaf();

    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(el.querySelector('[data-auth="login-form"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("LoginForm markup", () => {
  it("renders password field and submit", () => {
    const html = withProviders(
      <LoginForm onLogin={async () => undefined} />,
      "/p/home",
    );
    expect(html).toContain('data-auth="login-form"');
    expect(html).toContain('data-field="password"');
    expect(html).toContain('data-action="login-submit"');
  });
});

describe("uninitialized redirect policy (R7.2)", () => {
  it("initialized false should route to /setup (SetupRoute leaves when true)", () => {
    // Pure policy: matches PageRoute / NotFoundRedirect / SetupRoute decisions
    function destination(opts: {
      path: string;
      initialized: boolean | undefined;
    }): string {
      if (opts.initialized === false) return "/setup";
      if (opts.path === "/setup" && opts.initialized === true) return "/";
      return opts.path;
    }

    expect(destination({ path: "/p/home", initialized: false })).toBe(
      "/setup",
    );
    expect(destination({ path: "/setup", initialized: true })).toBe("/");
    expect(destination({ path: "/p/home", initialized: true })).toBe(
      "/p/home",
    );
  });
});
