import { useEffect, useState, type FormEvent } from "react";
import {
  createPageSchema,
  updatePageSchema,
  type CreatePageInput,
  type Page,
  type UpdatePageInput,
} from "@beacon/shared";

import {
  mutationErrorMessage,
  useCreatePageMutation,
  useDeletePageMutation,
  useUpdatePageMutation,
} from "../../api/mutations";
import { useT } from "../../copy";
import { ConfirmDialog } from "./ConfirmDialog";
import { notifyDialogClose, notifyDialogOpen } from "./EditModeToggle";
import { validateWithSchema } from "./form-utils";

export interface PageFormProps {
  /** When set, form is in edit mode for this page. */
  page?: Page;
  onSuccess?: (page: Page) => void;
  onCancel?: () => void;
  /** Show delete control (edit only). */
  allowDelete?: boolean;
}

type FieldState = {
  name: string;
  slug: string;
  isPrivate: boolean;
};

/**
 * Create / update page form with Shared_Contract zod validation (R20.6).
 * Delete uses a named confirm dialog (R20.5).
 */
export function PageForm({
  page,
  onSuccess,
  onCancel,
  allowDelete = true,
}: PageFormProps) {
  const isEdit = page !== undefined;
  const t = useT();
  const [fields, setFields] = useState<FieldState>(() => ({
    name: page?.name ?? "",
    slug: page?.slug ?? "",
    isPrivate: page?.isPrivate ?? false,
  }));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const createMut = useCreatePageMutation((msg) => setServerError(msg));
  const updateMut = useUpdatePageMutation((msg) => setServerError(msg));
  const deleteMut = useDeletePageMutation((msg) => setServerError(msg));

  useEffect(() => {
    if (confirmOpen) notifyDialogOpen();
    else notifyDialogClose();
    return () => notifyDialogClose();
  }, [confirmOpen]);

  const busy =
    createMut.isPending || updateMut.isPending || deleteMut.isPending;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setServerError(null);

    if (isEdit) {
      const body: UpdatePageInput = {};
      if (fields.name !== page.name) body.name = fields.name;
      if (fields.slug && fields.slug !== page.slug) body.slug = fields.slug;
      if (fields.isPrivate !== page.isPrivate) body.isPrivate = fields.isPrivate;

      const result = validateWithSchema(updatePageSchema, body);
      if (!result.ok) {
        setFieldErrors(result.fieldErrors);
        return;
      }
      setFieldErrors({});
      updateMut.mutate(
        { id: page.id, ...result.data },
        {
          onSuccess: (updated) => onSuccess?.(updated),
          onError: (err) => setServerError(mutationErrorMessage(err)),
        },
      );
      return;
    }

    const input: CreatePageInput = {
      name: fields.name,
      ...(fields.slug ? { slug: fields.slug } : {}),
      isPrivate: fields.isPrivate,
    };
    const result = validateWithSchema(createPageSchema, input);
    if (!result.ok) {
      setFieldErrors(result.fieldErrors);
      return;
    }
    setFieldErrors({});
    createMut.mutate(result.data, {
      onSuccess: (created) => onSuccess?.(created),
      onError: (err) => setServerError(mutationErrorMessage(err)),
    });
  };

  return (
    <form className="hp-form hp-page-form" onSubmit={onSubmit} noValidate>
      <div className="hp-field">
        <label htmlFor="page-name">{t("form.name")}</label>
        <input
          id="page-name"
          name="name"
          className="hp-input"
          value={fields.name}
          onChange={(ev) =>
            setFields((f) => ({ ...f, name: ev.target.value }))
          }
          aria-invalid={Boolean(fieldErrors.name)}
          disabled={busy}
        />
        {fieldErrors.name ? (
          <p className="hp-field-error" role="alert" data-field="name">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>

      <div className="hp-field">
        <label htmlFor="page-slug">{t("form.slug")}</label>
        <input
          id="page-slug"
          name="slug"
          className="hp-input"
          value={fields.slug}
          onChange={(ev) =>
            setFields((f) => ({ ...f, slug: ev.target.value }))
          }
          aria-invalid={Boolean(fieldErrors.slug)}
          disabled={busy}
          placeholder={t("form.slugPlaceholder")}
        />
        {fieldErrors.slug ? (
          <p className="hp-field-error" role="alert" data-field="slug">
            {fieldErrors.slug}
          </p>
        ) : null}
      </div>

      <div className="hp-field hp-field-row">
        <label htmlFor="page-private">
          <input
            id="page-private"
            name="isPrivate"
            type="checkbox"
            checked={fields.isPrivate}
            onChange={(ev) =>
              setFields((f) => ({ ...f, isPrivate: ev.target.checked }))
            }
            disabled={busy}
          />{" "}
          {t("form.privatePage")}
        </label>
      </div>

      {serverError ? (
        <p className="hp-form-error" role="alert" data-server-error="true">
          {serverError}
        </p>
      ) : null}

      <div className="hp-form-actions">
        {onCancel ? (
          <button
            type="button"
            className="hp-btn hp-btn-ghost"
            onClick={onCancel}
            disabled={busy}
          >
            {t("form.cancel")}
          </button>
        ) : null}
        <button
          type="submit"
          className="hp-btn hp-btn-primary"
          disabled={busy}
        >
          {isEdit ? t("form.savePage") : t("form.addPage")}
        </button>
        {isEdit && allowDelete ? (
          <button
            type="button"
            className="hp-btn hp-btn-danger"
            onClick={() => setConfirmOpen(true)}
            disabled={busy}
            data-delete-target={page.name}
          >
            {t("form.delete")}
          </button>
        ) : null}
      </div>

      {isEdit ? (
        <ConfirmDialog
          open={confirmOpen}
          targetName={page.name}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => {
            setConfirmOpen(false);
            deleteMut.mutate(page.id, {
              onSuccess: () => onSuccess?.(page),
              onError: (err) => setServerError(mutationErrorMessage(err)),
            });
          }}
        />
      ) : null}
    </form>
  );
}
