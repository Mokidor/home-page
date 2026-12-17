import { useEffect, useState, type FormEvent } from "react";
import {
  createLinkSchema,
  updateLinkSchema,
  type CreateLinkInput,
  type Link,
  type LinkRarity,
  type LinkSize,
  type UpdateLinkInput,
} from "@beacon/shared";

import {
  mutationErrorMessage,
  useCreateLinkMutation,
  useDeleteLinkMutation,
  useUpdateLinkMutation,
} from "../../api/mutations";
import { useT } from "../../copy";
import { CARD_RARITIES } from "../cards/card-rarity";
import { ConfirmDialog } from "./ConfirmDialog";
import { notifyDialogClose, notifyDialogOpen } from "./EditModeToggle";
import { validateWithSchema } from "./form-utils";

export interface LinkFormProps {
  /** Required for create (parent group). */
  groupId: number;
  link?: Link;
  onSuccess?: (link: Link) => void;
  onCancel?: () => void;
  allowDelete?: boolean;
}

type FieldState = {
  title: string;
  url: string;
  description: string;
  size: LinkSize;
  rarity: LinkRarity | "";
};

/**
 * Create / update link form with Shared_Contract zod validation (R20.6).
 * Submits via optimistic link mutations (R20.3 / R20.4).
 */
export function LinkForm({
  groupId,
  link,
  onSuccess,
  onCancel,
  allowDelete = true,
}: LinkFormProps) {
  const isEdit = link !== undefined;
  const t = useT();
  const [fields, setFields] = useState<FieldState>(() => ({
    title: link?.title ?? "",
    url: link?.url ?? "",
    description: link?.description ?? "",
    size: link?.size ?? "1x",
    rarity: link?.rarity ?? "",
  }));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const createMut = useCreateLinkMutation((msg) => setServerError(msg));
  const updateMut = useUpdateLinkMutation((msg) => setServerError(msg));
  const deleteMut = useDeleteLinkMutation((msg) => setServerError(msg));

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

    const nextRarity: LinkRarity | null =
      fields.rarity === "" ? null : fields.rarity;

    if (isEdit) {
      const body: UpdateLinkInput = {};
      if (fields.title !== link.title) body.title = fields.title;
      if (fields.url !== link.url) body.url = fields.url;
      const nextDesc = fields.description === "" ? null : fields.description;
      if (nextDesc !== link.description) body.description = nextDesc;
      if (fields.size !== link.size) body.size = fields.size;
      if (nextRarity !== (link.rarity ?? null)) body.rarity = nextRarity;

      const result = validateWithSchema(updateLinkSchema, body);
      if (!result.ok) {
        setFieldErrors(result.fieldErrors);
        return;
      }
      setFieldErrors({});
      updateMut.mutate(
        { id: link.id, ...result.data },
        {
          onSuccess: (updated) => onSuccess?.(updated),
          onError: (err) => setServerError(mutationErrorMessage(err)),
        },
      );
      return;
    }

    const input: CreateLinkInput = {
      groupId,
      title: fields.title,
      url: fields.url,
      description: fields.description === "" ? null : fields.description,
      size: fields.size,
      ...(nextRarity !== null ? { rarity: nextRarity } : {}),
    };
    const result = validateWithSchema(createLinkSchema, input);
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
    <form className="hp-form hp-link-form" onSubmit={onSubmit} noValidate>
      <div className="hp-field">
        <label htmlFor="link-title">{t("form.title")}</label>
        <input
          id="link-title"
          name="title"
          className="hp-input"
          value={fields.title}
          onChange={(ev) =>
            setFields((f) => ({ ...f, title: ev.target.value }))
          }
          aria-invalid={Boolean(fieldErrors.title)}
          disabled={busy}
        />
        {fieldErrors.title ? (
          <p className="hp-field-error" role="alert" data-field="title">
            {fieldErrors.title}
          </p>
        ) : null}
      </div>

      <div className="hp-field">
        <label htmlFor="link-url">URL</label>
        <input
          id="link-url"
          name="url"
          className="hp-input"
          value={fields.url}
          onChange={(ev) =>
            setFields((f) => ({ ...f, url: ev.target.value }))
          }
          aria-invalid={Boolean(fieldErrors.url)}
          disabled={busy}
          placeholder="https://"
        />
        {fieldErrors.url ? (
          <p className="hp-field-error" role="alert" data-field="url">
            {fieldErrors.url}
          </p>
        ) : null}
      </div>

      <div className="hp-field">
        <label htmlFor="link-description">{t("form.description")}</label>
        <input
          id="link-description"
          name="description"
          className="hp-input"
          value={fields.description}
          onChange={(ev) =>
            setFields((f) => ({ ...f, description: ev.target.value }))
          }
          disabled={busy}
        />
      </div>

      <div className="hp-field">
        <label htmlFor="link-size">{t("form.size")}</label>
        <select
          id="link-size"
          name="size"
          className="hp-input"
          value={fields.size}
          onChange={(ev) =>
            setFields((f) => ({
              ...f,
              size: ev.target.value as LinkSize,
            }))
          }
          disabled={busy}
        >
          <option value="1x">1x</option>
          <option value="2x">2x</option>
        </select>
        {fieldErrors.size ? (
          <p className="hp-field-error" role="alert" data-field="size">
            {fieldErrors.size}
          </p>
        ) : null}
      </div>

      <div className="hp-field">
        <label htmlFor="link-rarity">{t("form.rarity")}</label>
        <div
          id="link-rarity"
          className="hp-rarity-picker"
          role="group"
          aria-label={t("form.rarity")}
        >
          <button
            type="button"
            className="hp-rarity-option"
            data-rarity="auto"
            data-active={fields.rarity === "" ? "true" : undefined}
            aria-pressed={fields.rarity === ""}
            disabled={busy}
            onClick={() => setFields((f) => ({ ...f, rarity: "" }))}
          >
            {t("form.rarityAuto")}
          </button>
          {CARD_RARITIES.map((tier) => (
            <button
              key={tier}
              type="button"
              className="hp-rarity-option"
              data-rarity={tier}
              data-active={fields.rarity === tier ? "true" : undefined}
              aria-pressed={fields.rarity === tier}
              disabled={busy}
              onClick={() => setFields((f) => ({ ...f, rarity: tier }))}
            >
              {t(`form.rarity.${tier}`)}
            </button>
          ))}
        </div>
        {fieldErrors.rarity ? (
          <p className="hp-field-error" role="alert" data-field="rarity">
            {fieldErrors.rarity}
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
          {isEdit ? t("form.saveLink") : t("form.addLink")}
        </button>
        {isEdit && allowDelete ? (
          <button
            type="button"
            className="hp-btn hp-btn-danger"
            onClick={() => setConfirmOpen(true)}
            disabled={busy}
            data-delete-target={link.title}
          >
            {t("form.delete")}
          </button>
        ) : null}
      </div>

      {isEdit ? (
        <ConfirmDialog
          open={confirmOpen}
          targetName={link.title}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => {
            setConfirmOpen(false);
            deleteMut.mutate(link.id, {
              onSuccess: () => onSuccess?.(link),
              onError: (err) => setServerError(mutationErrorMessage(err)),
            });
          }}
        />
      ) : null}
    </form>
  );
}
