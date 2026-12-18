import { z } from "zod";
import { groupSchema } from "./group.schema";
import { linkSchema } from "./link.schema";

/**
 * Synchronous deterministic 64-bit digest (dual FNV-1a mix) of the hidden-group
 * search passphrase. Used on the client only to recognize passphrase submits
 * synchronously inside the search bar so normal searches never incur async
 * delay or popup-blocker risk; authoritative unlock verification always runs
 * server-side via POST /api/vault/unlock.
 */
export function vaultPassphraseDigest(passphrase: string): string {
  const input = `beacon-vault-v1:${passphrase.trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) * 0x45d9f3b);
    h2 = Math.imul(h2, 0x85ebca6b);
    h2 = (h2 << 13) | (h2 >>> 19);
  }
  h1 ^= h1 >>> 16;
  h1 = Math.imul(h1, 0x7feb352d);
  h1 ^= h1 >>> 15;
  h2 ^= h2 >>> 16;
  h2 = Math.imul(h2, 0x846ca68b);
  h2 ^= h2 >>> 15;
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export const vaultMetaResponseSchema = z.object({
  enabled: z.boolean(),
  digest: z.string().nullable(),
});
export type VaultMetaResponse = z.infer<typeof vaultMetaResponseSchema>;

export const vaultUnlockRequestSchema = z
  .object({
    passphrase: z.string().trim().min(1).max(64),
  })
  .strict();
export type VaultUnlockRequest = z.infer<typeof vaultUnlockRequestSchema>;

export const vaultUnlockResponseSchema = z.object({
  unlocked: z.boolean(),
  group: groupSchema.optional(),
  links: z.array(linkSchema).optional(),
});
export type VaultUnlockResponse = z.infer<typeof vaultUnlockResponseSchema>;

export const vaultConfigResponseSchema = z.object({
  enabled: z.boolean(),
  hasCustomPassphrase: z.boolean(),
  groupName: z.string().min(1).max(64),
  linkCount: z.number().int().nonnegative(),
  meta: vaultMetaResponseSchema,
});
export type VaultConfigResponse = z.infer<typeof vaultConfigResponseSchema>;

export const vaultConfigPutSchema = z
  .object({
    enabled: z.boolean().optional(),
    /** Passphrase string to update, or null/empty string to reset to default "888". */
    passphrase: z.union([z.string().trim().max(64), z.null()]).optional(),
    groupName: z.string().trim().min(1).max(64).optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "At least one field is required",
  });
export type VaultConfigPutInput = z.infer<typeof vaultConfigPutSchema>;
