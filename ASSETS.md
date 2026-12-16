# ASSETS.md · Beacon material registry

Registry of third-party and self-generated assets used by the Web app.
Every self-hosted file lists path, source URL, license, author, purpose, and byte size.

## Self-hosted fonts (`apps/web/public/fonts`)

| File | Path | Source URL | License | Author | Purpose | Bytes |
|------|------|------------|---------|--------|---------|------:|
| Space Grotesk Variable (wght) | `apps/web/public/fonts/SpaceGrotesk-Variable.woff2` | https://github.com/floriankarsten/space-grotesk (raw `fonts/woff2/SpaceGrotesk[wght].woff2`) | SIL Open Font License 1.1 | Florian Karsten | Display face (clock, tabs, group titles) | 49256 |
| Inter Variable Latin (wght) | `apps/web/public/fonts/Inter-Variable.woff2` | https://github.com/rsms/inter (latin subset via Fontsource VF: `inter:vf` latin-wght-normal) | SIL Open Font License 1.1 | Rasmus Andersson | Body face for Latin text | 48256 |

The bundled font licenses are in [Inter-OFL.txt](apps/web/public/fonts/Inter-OFL.txt) and [Space-Grotesk-OFL.txt](apps/web/public/fonts/Space-Grotesk-OFL.txt).

**Total self-hosted font size:** 97512 bytes (~95.2 KB), under the 200 KB budget (R26.4).

- `@font-face` rules use `font-display: swap` (see `apps/web/src/styles/base.css`).
- CJK glyphs never download a webfont. Stack:
  `-apple-system`, `PingFang SC`, `HarmonyOS Sans SC`, `MiSans`,
  `Microsoft YaHei UI`, `Microsoft YaHei`, `Noto Sans CJK SC`, `sans-serif`.
- If a font file is missing at runtime, the app falls back to that system stack and
  logs `Self-hosted font missing: <path>` (`apps/web/src/lib/fonts.ts`).

## Programmatic visuals (no external license)

| Asset | Implementation | License | Purpose |
|-------|----------------|---------|---------|
| Background radial gradients | Pure CSS on `.hp-backdrop` (`layout.css` / theme presets) | Self-generated; no external license | Ambient accent glow |
| Noise / grain | Inline SVG `feTurbulence` data-URI | Self-generated; no external license | Empty-state and surface texture |

## Icons

| Asset | Source | License | Purpose |
|-------|--------|---------|---------|
| Lucide icons | `lucide-react` (https://lucide.dev) | ISC | Sole UI icon set; strokeWidth 1.5; sizes 16 / 20 / 24 |

## Third-party runtime services

| Service | Endpoint | Terms | Used by | Purpose |
|---------|----------|-------|---------|---------|
| Google S2 favicon service | `https://www.google.com/s2/favicons?domain=<host>&sz=<size>` | No standalone license; undocumented endpoint governed by the [Google Terms of Service](https://policies.google.com/terms). No SLA, no availability guarantee, may change or disappear without notice. | `apps/web/src/lib/favicon.ts:27` (`deriveFaviconUrl`) | Favicon images for links whose `iconType` is `favicon` |

**Not reached by a fresh install.** The eight seeded default bookmarks (`packages/db/src/seed.ts`, `DEFAULT_GROUP_SPECS`) ship `iconType: "lucide"` with bundled Lucide icons, so a brand-new instance renders its first screen without touching this endpoint. It is only reached once the operator creates links themselves, where `iconType` still defaults to `favicon`.

**Privacy impact (must be resolved before public deployment).** Every `favicon` card renders an `<img>` pointing at Google's S2 endpoint, one request per distinct host. The request is issued by the visitor's browser, so Google receives:

- the hostname of every bookmark on every page the visitor loads, which together outlines the operator's (or visitor's) browsing interests;
- the visitor's IP address and User-Agent;
- a `Referer` disclosing the Beacon instance URL, unless the deployment sets a stricter referrer policy.

Guests of a `visitor_mode` instance are exposed the same way. Nothing about this leak is visible in the UI.

**Privacy status (v3 §F.3 — proxy landed).** The primary favicon source is now the same-origin `/api/icon` proxy (`apps/server/src/routes/icon.ts`): the server fetches the icon from the pinned S2 upstream and serves the bytes from the Beacon origin, so Google no longer sees visitor IPs / User-Agents / Referers for the primary path. The direct S2 / DuckDuckGo / `/favicon.ico` URLs remain only as browser-side fallbacks when the proxy errors — a degraded-mode leak surface, listed here so the trade-off stays visible:

- fallbacks fire only after a proxy failure (server down, upstream 5xx);
- when they do, the visitor's browser talks to the third party directly with the pre-v3 exposure described above.

## Deferred theme fonts (not bundled this round)

| Family | Planned source | License | Theme |
|--------|----------------|---------|-------|
| Clash Display + Satoshi | fontshare.com (self-host when Signal ships) | ITF FFL | Signal |
| Fraunces + Archivo | GitHub OFL sources | SIL OFL 1.1 | Ledger |
