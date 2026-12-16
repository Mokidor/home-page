import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createLinkSchema,
  createPageSchema,
  updatePageSchema,
} from "@beacon/shared";

import { useUiStore } from "../../hooks/useUiStore";
import { ConfirmDialog } from "./ConfirmDialog";
import { EditModeToggle } from "./EditModeToggle";
import {
  deleteConfirmMessage,
  fieldErrorsFromZod,
  shouldExitEditModeOnEsc,
  validateWithSchema,
} from "./form-utils";

function wrap(node: ReactNode): string {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client: qc }, node),
  );
}

describe("form validation (R20.6)", () => {
  it("surfaces field-level messages for empty link title/url", () => {
    const result = validateWithSchema(createLinkSchema, {
      groupId: 1,
      title: "",
      url: "not-a-url",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.fieldErrors.title).toBeTruthy();
    expect(result.fieldErrors.url).toBeTruthy();
  });

  it("accepts valid create link payload", () => {
    const result = validateWithSchema(createLinkSchema, {
      groupId: 1,
      title: "Docs",
      url: "https://example.com/",
    });
    expect(result.ok).toBe(true);
  });

  it("rejects empty page name and bad slug", () => {
    const emptyName = validateWithSchema(createPageSchema, { name: "" });
    expect(emptyName.ok).toBe(false);
    if (!emptyName.ok) {
      expect(emptyName.fieldErrors.name).toBeTruthy();
    }

    const badSlug = validateWithSchema(createPageSchema, {
      name: "Ok",
      slug: "Bad_Slug",
    });
    expect(badSlug.ok).toBe(false);
    if (!badSlug.ok) {
      expect(badSlug.fieldErrors.slug).toBeTruthy();
    }
  });

  it("update page requires at least one field", () => {
    const result = validateWithSchema(updatePageSchema, {});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      // refine message lands on _form or empty path
      const messages = Object.values(result.fieldErrors).join(" ");
      expect(messages.length).toBeGreaterThan(0);
    }
  });

  it("fieldErrorsFromZod keeps first message per path", () => {
    const parsed = createPageSchema.safeParse({ name: "" });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const errors = fieldErrorsFromZod(parsed.error);
    expect(errors.name).toBeTruthy();
  });
});

describe("delete confirm dialog (R20.5)", () => {
  it("message includes target name", () => {
    expect(deleteConfirmMessage("Work")).toContain("Work");
    expect(deleteConfirmMessage('My "Page"')).toContain('My "Page"');
  });

  it("renders target name in dialog body when open", () => {
    const html = wrap(
      createElement(ConfirmDialog, {
        open: true,
        targetName: "Engineering",
        onConfirm: () => {},
        onCancel: () => {},
      }),
    );
    expect(html).toContain("Engineering");
    expect(html).toContain("删除");
    expect(html).toContain('data-confirm-target="Engineering"');
  });

  it("renders nothing when closed", () => {
    const html = wrap(
      createElement(ConfirmDialog, {
        open: false,
        targetName: "X",
        onConfirm: () => {},
        onCancel: () => {},
      }),
    );
    expect(html).toBe("");
  });
});

describe("Esc exits edit mode when no dialog (R20.7)", () => {
  beforeEach(() => {
    useUiStore.setState({
      editMode: false,
      activePageSlug: null,
      selectedEngineId: null,
    });
  });

  it("shouldExitEditModeOnEsc pure rules", () => {
    expect(
      shouldExitEditModeOnEsc({
        editMode: true,
        dialogOpen: false,
        key: "Escape",
      }),
    ).toBe(true);
    expect(
      shouldExitEditModeOnEsc({
        editMode: true,
        dialogOpen: true,
        key: "Escape",
      }),
    ).toBe(false);
    expect(
      shouldExitEditModeOnEsc({
        editMode: false,
        dialogOpen: false,
        key: "Escape",
      }),
    ).toBe(false);
    expect(
      shouldExitEditModeOnEsc({
        editMode: true,
        dialogOpen: false,
        key: "Enter",
      }),
    ).toBe(false);
  });

  it("applies store transition when Esc rule matches", () => {
    useUiStore.getState().setEditMode(true);
    expect(useUiStore.getState().editMode).toBe(true);

    if (
      shouldExitEditModeOnEsc({
        editMode: useUiStore.getState().editMode,
        dialogOpen: false,
        key: "Escape",
      })
    ) {
      useUiStore.getState().setEditMode(false);
    }
    expect(useUiStore.getState().editMode).toBe(false);

    // With dialog open, Esc must not clear edit mode via this rule
    useUiStore.getState().setEditMode(true);
    if (
      shouldExitEditModeOnEsc({
        editMode: true,
        dialogOpen: true,
        key: "Escape",
      })
    ) {
      useUiStore.getState().setEditMode(false);
    }
    expect(useUiStore.getState().editMode).toBe(true);
  });
});

describe("guest: edit controls absent from DOM (R20.1 / R10.4)", () => {
  it("EditModeToggle renders empty for unauthenticated", () => {
    const html = wrap(
      createElement(EditModeToggle, { authenticated: false }),
    );
    expect(html).toBe("");
    expect(html).not.toContain("编辑");
    expect(html).not.toContain("data-edit-controls");
  });

  it("EditModeToggle renders control for admin", () => {
    const html = wrap(
      createElement(EditModeToggle, { authenticated: true }),
    );
    expect(html).toContain("data-edit-controls");
    expect(html).toContain("编辑");
  });

  it("MoveButtons absent when editMode is off", async () => {
    const { MoveButtons } = await import("./MoveButtons");
    const html = wrap(
      createElement(MoveButtons, {
        index: 1,
        total: 3,
        editMode: false,
        forceShow: true,
        onMove: () => {},
      }),
    );
    expect(html).toBe("");
    expect(html).not.toContain("data-move-buttons");
  });

  it("MoveButtons render with aria-labels when editMode on", async () => {
    const { MoveButtons } = await import("./MoveButtons");
    const html = wrap(
      createElement(MoveButtons, {
        index: 1,
        total: 3,
        editMode: true,
        forceShow: true,
        itemLabel: "Docs",
        onMove: () => {},
      }),
    );
    expect(html).toContain("data-move-buttons");
    expect(html).toContain('aria-label="上移 Docs"');
    expect(html).toContain('aria-label="下移 Docs"');
  });
});
