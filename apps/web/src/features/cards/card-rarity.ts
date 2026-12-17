import type { Link, LinkRarity } from "@beacon/shared";

/** Ordered border effect tiers from understated frost (N) to prism (UR). */
export const CARD_RARITIES: readonly LinkRarity[] = [
  "N",
  "R",
  "SR",
  "SSR",
  "UR",
] as const;

/** Signature accent fallback per tier when a link has no custom accent. */
export const RARITY_ACCENT: Readonly<Record<LinkRarity, string>> = {
  N: "#9fb0cc",
  R: "#4cb4ff",
  SR: "#b975ff",
  SSR: "#f7ba3e",
  UR: "#63e6ff",
};

/** Rich glowing effect tiers used for automatic random assignment. */
const AUTO_EFFECT_POOL: readonly LinkRarity[] = ["R", "SR", "SSR", "UR"];

/**
 * Per-session cache so each auto-assigned card keeps a stable random effect
 * across re-renders and 360-degree flips without flickering, while refreshing
 * on a new page load.
 */
const sessionAutoCache = new Map<number, LinkRarity>();
let shuffleBag: LinkRarity[] = [];

function isValidRarity(value: unknown): value is LinkRarity {
  return (
    value === "N" ||
    value === "R" ||
    value === "SR" ||
    value === "SSR" ||
    value === "UR"
  );
}

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function drawFromRandomBag(randomFn: () => number = Math.random): LinkRarity {
  if (shuffleBag.length === 0) {
    shuffleBag = [...AUTO_EFFECT_POOL];
    for (let i = shuffleBag.length - 1; i > 0; i--) {
      const j = Math.floor(randomFn() * (i + 1));
      const tmp = shuffleBag[i]!;
      shuffleBag[i] = shuffleBag[j]!;
      shuffleBag[j] = tmp;
    }
  }
  return shuffleBag.pop() ?? "SSR";
}

/** Clear the per-session random effect cache (useful in tests). */
export function resetAutoRarityCache(): void {
  sessionAutoCache.clear();
  shuffleBag = [];
}

/**
 * Resolve the visual border effect tier for a bookmark card.
 * - Explicit `link.rarity` pins that exact effect.
 * - Otherwise, in the browser each card draws randomly from a balanced shuffle
 *   bag (R / SR / SSR / UR) and caches it for the session; during SSR it falls
 *   back to a deterministic hash so static markup stays pure.
 */
export function resolveCardRarity(
  link: Pick<Link, "id" | "url" | "rarity" | "size">,
): LinkRarity {
  if (isValidRarity(link.rarity)) {
    return link.rarity;
  }
  if (typeof window !== "undefined") {
    const cached = sessionAutoCache.get(link.id);
    if (cached) return cached;
    const picked = drawFromRandomBag();
    sessionAutoCache.set(link.id, picked);
    return picked;
  }
  const idx =
    stableHash(`${link.id}:${link.url}`) % AUTO_EFFECT_POOL.length;
  return AUTO_EFFECT_POOL[idx] ?? "SR";
}
