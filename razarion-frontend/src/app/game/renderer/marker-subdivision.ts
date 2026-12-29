export interface MarkerPoint2D {
  x: number;
  y: number;
}

/** No edge of a region marker is longer than this (m), so it follows the slopes of the terrain. */
const TARGET_EDGE = 2;
/** On level ground there is nothing to follow; from this length on (m) a piece is looked at. */
const LEVEL_EDGE = 8;
/** At most 2^10 pieces of one triangle: in a region hundreds of metres wide the edges stay longer. */
const MAX_DEPTH = 10;

/**
 * Cuts a triangle at the middle of its longest edge until no edge is longer than {@link TARGET_EDGE}.
 * <p>
 * It was cut into four at every step, the short edges as often as the long one. A region along a coast is
 * all long narrow triangles: the harbour zone around the island of planet 1 came to 825 600 vertices
 * (2026-12-29). An edge two triangles share is cut in the same places on both sides, so they stay closed.
 * @param height the marker's height at a point; three corners of the same height end the cutting at {@link LEVEL_EDGE}
 */
export function subdivideTriangle(a: MarkerPoint2D, b: MarkerPoint2D, c: MarkerPoint2D, out: MarkerPoint2D[][],
                                  height?: (x: number, y: number) => number, depth = 0): void {
  const ab = Math.hypot(a.x - b.x, a.y - b.y), bc = Math.hypot(b.x - c.x, b.y - c.y), ca = Math.hypot(c.x - a.x, c.y - a.y);
  const longest = Math.max(ab, bc, ca);
  const level = () => !!height && height(a.x, a.y) === height(b.x, b.y) && height(b.x, b.y) === height(c.x, c.y);
  if (longest <= TARGET_EDGE || depth >= MAX_DEPTH || (longest <= LEVEL_EDGE && level())) {
    out.push([a, b, c]);
    return;
  }
  // Turned so that the longest edge is the first one, the winding stays
  const [p, q, r] = longest === ab ? [a, b, c] : longest === bc ? [b, c, a] : [c, a, b];
  const middle = {x: (p.x + q.x) / 2, y: (p.y + q.y) / 2};
  subdivideTriangle(p, middle, r, out, height, depth + 1);
  subdivideTriangle(middle, q, r, out, height, depth + 1);
}
