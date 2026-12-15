import type { CSSProperties } from "react";

/**
 * Lengths (% of the perimeter) of the stacked dashes that draw the fading
 * tail: the longest is the tail end, and all share the same head.
 * The first (longest) value must match the 24 / 76 in the `.highlight-arc`
 * dash pattern in globals.css, or the heads stop lining up.
 */
const TAIL_LENGTHS = [24, 23, 22, 21, 20, 16, 14, 12, 8, 4];

/**
 * A ring with a bright arc that travels around its parent, then fades out
 * (styles: `highlight-ring` in globals.css). The parent needs
 * `position: relative` (the `highlight-card` utility sets it).
 */
export function HighlightRing() {
  return (
    <svg aria-hidden="true" className="highlight-ring">
      {/* pathLength="100" makes dash lengths a percentage of the perimeter,
          so the arc moves at the same speed on every edge. */}
      <rect className="highlight-track" pathLength={100} />
      {/* Fading tail: dashes of decreasing length share the same head, so
          the overlap (and the colour) is densest at the front. */}
      {TAIL_LENGTHS.map((len) => (
        <rect
          key={len}
          className="highlight-arc"
          pathLength={100}
          style={{ "--len": len } as CSSProperties}
        />
      ))}
    </svg>
  );
}
