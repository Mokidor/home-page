import { create } from "zustand";
import {
  vaultPassphraseDigest,
  type Group,
  type Link,
  type VaultMetaResponse,
  type VaultUnlockResponse,
} from "@beacon/shared";

import { apiClient } from "../../api/client";

export interface VaultState {
  meta: VaultMetaResponse | null;
  metaLoaded: boolean;
  unlocked: boolean;
  loading: boolean;
  passphrase: string | null;
  group: Group | null;
  links: Link[];
  loadMeta: (force?: boolean) => Promise<void>;
  syncMeta: (meta: VaultMetaResponse, updatedPassphrase?: string | null) => void;
  matchesPassphrase: (raw: string) => boolean;
  unlock: (passphrase: string) => Promise<boolean>;
  refresh: () => Promise<void>;
  lock: () => void;
}

let inFlightMeta: Promise<void> | null = null;

export const useVaultStore = create<VaultState>((set, get) => ({
  meta: null,
  metaLoaded: false,
  unlocked: false,
  loading: false,
  passphrase: null,
  group: null,
  links: [],

  loadMeta: async (force = false) => {
    if (!force && get().metaLoaded) return;
    if (typeof fetch !== "function") return;
    if (!force && inFlightMeta) return inFlightMeta;

    const req = apiClient
      .get<VaultMetaResponse>("/api/vault/meta")
      .then((meta) => {
        set((prev) => ({
          meta,
          metaLoaded: true,
          ...(meta.enabled
            ? { unlocked: prev.unlocked }
            : {
                unlocked: false,
                loading: false,
                passphrase: null,
                group: null,
                links: [],
              }),
        }));
      })
      .catch(() => {
        // Ignore when visitor mode is off or in isolated unit tests.
      })
      .finally(() => {
        if (inFlightMeta === req) inFlightMeta = null;
      });

    inFlightMeta = req;
    return req;
  },

  syncMeta: (meta, updatedPassphrase) => {
    set((prev) => ({
      meta,
      metaLoaded: true,
      ...(meta.enabled
        ? {
            unlocked: prev.unlocked,
            ...(prev.unlocked && updatedPassphrase
              ? { passphrase: updatedPassphrase }
              : {}),
          }
        : {
            unlocked: false,
            loading: false,
            passphrase: null,
            group: null,
            links: [],
          }),
    }));
  },

  matchesPassphrase: (raw) => {
    const { meta } = get();
    const trimmed = raw.trim();
    if (!meta?.enabled || !meta.digest || !trimmed) return false;
    return vaultPassphraseDigest(trimmed) === meta.digest;
  },

  unlock: async (raw) => {
    const trimmed = raw.trim();
    if (!trimmed) return false;
    set({ loading: true });
    try {
      const res = await apiClient.post<VaultUnlockResponse>("/api/vault/unlock", {
        passphrase: trimmed,
      });
      if (res.unlocked && res.group) {
        set({
          unlocked: true,
          loading: false,
          passphrase: trimmed,
          group: res.group,
          links: res.links ?? [],
        });
        return true;
      }
      set({ loading: false });
      return false;
    } catch {
      set({ loading: false });
      return false;
    }
  },

  refresh: async () => {
    const { unlocked, passphrase } = get();
    if (!unlocked || !passphrase) return;
    try {
      const res = await apiClient.post<VaultUnlockResponse>("/api/vault/unlock", {
        passphrase,
      });
      if (res.unlocked && res.group) {
        set({
          group: res.group,
          links: res.links ?? [],
        });
      } else {
        get().lock();
      }
    } catch {
      // Keep current snapshot on transient error.
    }
  },

  lock: () => {
    set({
      unlocked: false,
      loading: false,
      passphrase: null,
      group: null,
      links: [],
    });
  },
}));
