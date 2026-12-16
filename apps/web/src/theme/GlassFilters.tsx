/**
 * Liquid Glass SVG filters (design §5.1 material).
 *
 * Why not just `backdrop-filter: blur()`
 * -------------------------------------
 * Blur DIFFUSES the backdrop; it never bends it, so the surface reads as etched
 * plastic ("frosted"). Real glass REFRACTS: straight lines behind the pane bow
 * near the rim, and each colour channel bends slightly differently (dispersion),
 * which is what produces the faint prismatic fringe on a thick edge.
 *
 * Why a LENS map and not turbulence
 * ---------------------------------
 * An earlier version drove `feDisplacementMap` with `feTurbulence`. That applies
 * a uniform random wobble across the whole surface: at small scale it is
 * indistinguishable from extra blur, at large scale it smears the backdrop into
 * mush. Physical glass does the opposite — displacement is ~zero across the flat
 * centre and rises sharply at the curved rim.
 *
 * So the displacement source here is a hand-built NORMAL MAP: an inline SVG whose
 * red channel encodes horizontal surface slope and green encodes vertical slope.
 * Both sit at the neutral 128 across the middle and ramp to 0/255 in the outer
 * band, so `feDisplacementMap` leaves the centre untouched and lenses the edges.
 *
 * Perf: the map is a static data URI and the field is not animated, so this is
 * one filter pass with nothing per frame. Browsers that ignore filter functions
 * inside `backdrop-filter` (notably Safari) fall back to the plain blur, which
 * still renders a usable — if frosted — surface.
 */

export const GLASS_REFRACT_ID = "hp-glass-refract";

/**
 * Build the lens normal map as a data URI.
 *
 * `edge` is the fraction of each side occupied by the curved rim (0.18 = the
 * outer 18% bends, the middle 64% is flat glass). Larger `edge` = a fatter,
 * rounder bevel; smaller = a thin sharp lip.
 */
function lensMapDataUri(edge: number): string {
  const inner = (edge * 100).toFixed(1);
  const outer = ((1 - edge) * 100).toFixed(1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">
<defs>
<linearGradient id="h" x1="0" y1="0" x2="1" y2="0">
<stop offset="0%" stop-color="rgb(255,128,0)"/>
<stop offset="${inner}%" stop-color="rgb(128,128,0)"/>
<stop offset="${outer}%" stop-color="rgb(128,128,0)"/>
<stop offset="100%" stop-color="rgb(0,128,0)"/>
</linearGradient>
<linearGradient id="v" x1="0" y1="0" x2="0" y2="1">
<stop offset="0%" stop-color="rgb(0,255,0)"/>
<stop offset="${inner}%" stop-color="rgb(0,128,0)"/>
<stop offset="${outer}%" stop-color="rgb(0,128,0)"/>
<stop offset="100%" stop-color="rgb(0,0,0)"/>
</linearGradient>
</defs>
<rect width="240" height="240" fill="rgb(128,128,0)"/>
<rect width="240" height="240" fill="url(#h)"/>
<rect width="240" height="240" fill="url(#v)" style="mix-blend-mode:lighten"/>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

interface RefractFilterProps {
  id: string;
  /** Displacement magnitude in px at the rim. */
  scale: number;
  /** Fraction of each side that bends (see lensMapDataUri). */
  edge: number;
  /** Extra px of displacement on red vs blue — chromatic dispersion. */
  dispersion: number;
}

function RefractFilter({ id, scale, edge, dispersion }: RefractFilterProps) {
  const map = lensMapDataUri(edge);
  return (
    <filter
      id={id}
      x="-15%"
      y="-15%"
      width="130%"
      height="130%"
      colorInterpolationFilters="sRGB"
    >
      {/* The lens normal map, stretched over the filter region. */}
      <feImage href={map} preserveAspectRatio="none" result="lens" />
      {/* Soften the ramp so the bevel is a smooth curve, not a hard crease. */}
      <feGaussianBlur in="lens" stdDeviation={2} result="field" />

      {/*
       * TWO displacement passes, not three.
       *
       * Measured cost of the earlier three-pass version (R/G/B each displaced,
       * then recombined) plus specular lighting, forced repaints at 1440x900:
       *     1 card  16.6ms   12 cards  33.0ms   40 cards  74.2ms
       * against 44.8ms for 40 cards with no filter at all — i.e. the filter was
       * ~40% of paint time and 40 cards blew the 16ms frame budget outright.
       *
       * Dropping to two passes (a base displacement plus one offset copy that
       * only contributes its red channel) keeps a visible chromatic fringe at
       * the rim, which is the part the eye actually reads as glass, while
       * removing a full displacement and the lighting pass.
       */}
      <feDisplacementMap
        in="SourceGraphic"
        in2="field"
        scale={scale}
        xChannelSelector="R"
        yChannelSelector="G"
        result="base"
      />
      <feDisplacementMap
        in="SourceGraphic"
        in2="field"
        scale={scale + dispersion}
        xChannelSelector="R"
        yChannelSelector="G"
        result="fringePass"
      />
      {/* Keep only the fringe's red channel and screen it over the base. */}
      <feColorMatrix
        in="fringePass"
        type="matrix"
        values="0.9 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.55 0"
        result="fringe"
      />
      <feBlend in="base" in2="fringe" mode="screen" />
    </filter>
  );
}

/** Mount once per document (rendered by App). Hidden from layout and a11y. */
export function GlassFilters() {
  return (
    <svg
      className="hp-glass-filters"
      aria-hidden="true"
      focusable="false"
      width={0}
      height={0}
      style={{
        position: "absolute",
        width: 0,
        height: 0,
        overflow: "hidden",
        pointerEvents: "none",
      }}
    >
      <defs>
        {/*
         * A SINGLE shared filter. Hover no longer swaps to a stronger variant:
         * changing the url() mid-interaction forced a per-card backdrop
         * re-snapshot, and the second definition was pure cost on every page.
         * The "thicker glass" impression now comes from the sheen and the lift.
         */}
        <RefractFilter
          id={GLASS_REFRACT_ID}
          scale={22}
          edge={0.16}
          dispersion={3}
        />
      </defs>
    </svg>
  );
}

export default GlassFilters;
