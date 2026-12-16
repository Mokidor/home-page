/**
 * Shared form helpers for edit-mode forms (zod field errors, delete confirm).
 */

import type { ZodError, ZodTypeAny } from "zod";

import { t } from "../../copy";

/** Map zod issues to first message per top-level field path. */
export function fieldErrorsFromZod(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : "_form";
    if (!(key in out)) {
      out[key] = issue.message;
    }
  }
  return out;
}

/**
 * Validate form values with a shared-contract schema.
 * Returns field-level messages on failure; empty object on success.
 */
export function validateWithSchema<T extends ZodTypeAny>(
  schema: T,
  values: unknown,
): { ok: true; data: T["_output"] } | { ok: false; fieldErrors: Record<string, string> } {
  const parsed = schema.safeParse(values);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }
  return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
}

/** Delete confirmation copy including the target display name (R20.5). */
export function deleteConfirmMessage(targetName: string): string {
  return t("confirm.message", { name: targetName });
}

/**
 * Whether Esc should exit edit mode (R20.7).
 * Esc exits only when edit mode is on and no dialog is open.
 */
export function shouldExitEditModeOnEsc(options: {
  editMode: boolean;
  dialogOpen: boolean;
  key: string;
}): boolean {
  return (
    options.editMode &&
    !options.dialogOpen &&
    (options.key === "Escape" || options.key === "Esc")
  );
}
