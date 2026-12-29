/** How far the sea goes on beyond the planet's edge (m): the camera sees 800 m at most (maxZ). */
export const SEA_REACH = 800;
/** The ground height the water's shader gets there: the open sea of the planets. */
export const SEA_FLOOR = -10;
/** Side of a terrain tile (m): the water texture repeats with it. */
const TILE = 160;

export interface SeaStrip {
  positions: number[];
  indices: number[];
  normals: number[];
  uvs: number[];
  uvs2: number[];
}

/**
 * Four strips around the planet (0/0 to width/height) that leave out the planet itself. The texture
 * coordinates run on from the terrain tiles' own (a tile is 0 to 1), so waves cross the edge without a seam.
 */
export function seaAroundPlanet(width: number, height: number): SeaStrip[] {
  const far = SEA_REACH;
  return [
    strip(-far, height, width + far, height + far),
    strip(-far, -far, width + far, 0),
    strip(-far, 0, 0, height),
    strip(width, 0, width + far, height)
  ];
}

function strip(x0: number, z0: number, x1: number, z1: number): SeaStrip {
  const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  return {
    positions: corners.flatMap(([x, z]) => [x, 0, z]),
    indices: [0, 1, 2, 0, 2, 3],   // facing up, as the terrain's own triangles (bL, bR, tL)
    normals: corners.flatMap(() => [0, 1, 0]),
    uvs: corners.flatMap(([x, z]) => [x / TILE, z / TILE]),
    uvs2: corners.flatMap(() => [SEA_FLOOR, 0])
  };
}
