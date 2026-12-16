import { useEffect, useState, type FormEvent } from "react";
import {
  createGroupSchema,
  updateGroupSchema,
  type CreateGroupInput,
  type Group,
  type UpdateGroupInput,
} from "@beacon/shared";

import {
  mutationErrorMessage,
  useCreateGroupMutation,
  useDeleteGroupMutation,
  useUpdateGroupMutation,
} from "../../api/mutations";
import { useT } from "../../copy";
import { ConfirmDialog } from "./ConfirmDialog";
import { notifyDialogClose, notifyDialogOpen } from "./EditModeToggle";
import { validateWithSchema } from "./form-utils";

export interface GroupFormProps {
  /** Required for create (parent page). */
  pageId: number;
  group?: Group;
  onSuccess?: (group: Group) => void;
  onCancel?: () => void;
  allowDelete?: boolean;
}

/**
 * Create / update group form with Shared_Contract zod validation (R20.6).
 */
export function GroupForm({
  pageId,
  group,
  onSuccess,
  onCancel,
  allowDelete = true,
}: GroupFormProps) {
  const isEdit = group !== undefined;
  const t = useT();
  const [name, setName] = useState(group?.name ?? "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const createMut = useCreateGroupMutation((msg) => setServerError(msg));
  const updateMut = useUpdateGroupMutation((msg) => setServerError(msg));
  const deleteMut = useDeleteGroupMutation((msg) => setServerError(msg));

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
      const body: UpdateGroupInput = {};
      if (name !== group.name) body.name = name;
      const result = validateWithSchema(updateGroupSchema, body);
      if (!result.ok) {
        setFieldErrors(result.fieldErrors);
        return;
      }
      setFieldErrors({});
      updateMut.mutate(
        { id: group.id, ...result.data },
        {
          onSuccess: (updated) => onSuccess?.(updated),
          onError: (err) => setServerError(mutationErrorMessage(err)),
        },
      );
      return;
    }

    const input: CreateGroupInput = { pageId, name };
    const result = validateWithSchema(createGroupSchema, input);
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
    <form className="hp-form hp-group-form" onSubmit={onSubmit} noValidate>
      <div className="hp-field">
        <label htmlFor="group-name">{t("form.name")}</label>
        <input
          id="group-name"
          name="name"
          className="hp-input"
          value={name}
          onChange={(ev) => setName(ev.target.value)}
          aria-invalid={Boolean(fieldErrors.name)}
          disabled={busy}
        />
        {fieldErrors.name ? (
          <p className="hp-field-error" role="alert" data-field="name">
            {fieldErrors.name}
          </p>
        ) : null}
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
          {isEdit ? t("form.saveGroup") : t("form.addGroup")}
        </button>
        {isEdit && allowDelete ? (
          <button
            type="button"
            className="hp-btn hp-btn-danger"
            onClick={() => setConfirmOpen(true)}
            disabled={busy}
            data-delete-target={group.name}
          >
            {t("form.delete")}
          </button>
        ) : null}
      </div>

      {isEdit ? (
        <ConfirmDialog
          open={confirmOpen}
          targetName={group.name}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => {
            setConfirmOpen(false);
            deleteMut.mutate(group.id, {
              onSuccess: () => onSuccess?.(group),
              onError: (err) => setServerError(mutationErrorMessage(err)),
            });
          }}
        />
      ) : null}
    </form>
  );
}
