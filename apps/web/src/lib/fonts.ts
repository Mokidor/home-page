/**
 * Self-hosted font presence checks (R26.5 / design Property 62).
 * Missing files fall back via CSS font stacks; we only warn with the path.
 */

/** Public paths of self-hosted variable woff2 files. */
export const SELF_HOSTED_FONT_PATHS = [
  "/fonts/SpaceGrotesk-Variable.woff2",
  "/fonts/Inter-Variable.woff2",
] as const;

/** Exact console warning for a missing font path (Property 62). */
export function missingFontWarning(path: string): string {
  return `Self-hosted font missing: ${path}`;
}

/**
 * Probe font URLs. On non-OK or network failure, log a warning that includes
 * the exact path. Rendering already falls back to the system CJK/body stack
 * defined in styles/base.css when @font-face src fails.
 */
export async function checkSelfHostedFonts(
  paths: readonly string[] = SELF_HOSTED_FONT_PATHS,
  fetchImpl: typeof fetch = fetch,
  warn: (msg: string) => void = (msg) => console.warn(msg),
): Promise<string[]> {
  const missing: string[] = [];
  await Promise.all(
    paths.map(async (path) => {
      try {
        const res = await fetchImpl(path, { method: "HEAD" });
        if (!res.ok) {
          missing.push(path);
          warn(missingFontWarning(path));
        }
      } catch {
        missing.push(path);
        warn(missingFontWarning(path));
      }
    }),
  );
  return missing;
}
