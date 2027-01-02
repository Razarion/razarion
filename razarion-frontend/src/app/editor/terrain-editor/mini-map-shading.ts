/**
 * Colours of the minimap the terrain editor saves for the radar: a height ramp lit by a hill shade.
 *
 * The old minimap painted one flat colour per height band from a single node per pixel, so slopes,
 * cliffs and plateaus vanished into large green and brown fields. Here a pixel gets the mean height
 * of the nodes under it, its colour is interpolated along {@link MINI_MAP_RAMP}, and the slope
 * against a light from the north-west makes it lighter or darker - the look of the player-route map
 * of 2026-12-06 (razarion-ai-content render of the PROD height map).
 */

/** Height in metres to colour; between two stops the colour is interpolated. */
export const MINI_MAP_RAMP: ReadonlyArray<readonly [number, readonly [number, number, number]]> = [
  [-12, [22, 52, 92]],
  [-4, [38, 92, 140]],
  [-0.3, [70, 140, 170]],
  [0, [206, 196, 146]],
  [0.35, [150, 176, 96]],
  [4, [112, 152, 74]],
  [10, [92, 128, 64]],
  [18, [126, 118, 82]],
  [30, [140, 128, 108]],
  [50, [168, 162, 152]],
  [90, [228, 226, 222]],
];

/** Light from the north-west (-x, +y in world coordinates), a little above the horizon. */
const LIGHT_X = -0.6;
const LIGHT_Y = 0.6;
const LIGHT_Z = 0.55;

export function miniMapRampRgb(height: number): [number, number, number] {
  if (height <= MINI_MAP_RAMP[0][0]) {
    return [...MINI_MAP_RAMP[0][1]];
  }
  for (let i = 1; i < MINI_MAP_RAMP.length; i++) {
    const [h1, c1] = MINI_MAP_RAMP[i];
    if (height < h1) {
      const [h0, c0] = MINI_MAP_RAMP[i - 1];
      const t = (height - h0) / (h1 - h0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return [...MINI_MAP_RAMP[MINI_MAP_RAMP.length - 1][1]];
}

/**
 * The colour of one minimap pixel.
 * @param height mean height under the pixel (m)
 * @param slopeX height change per metre towards +x (east)
 * @param slopeY height change per metre towards +y (north, world coordinates)
 */
export function miniMapRgb(height: number, slopeX: number, slopeY: number): [number, number, number] {
  const nx = -slopeX, ny = -slopeY, nz = 1;
  const shade = (nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z) / Math.hypot(nx, ny, nz);
  // Water keeps its colour (the shade only hints at the bottom), land is lit fully.
  const k = height < 0 ? 0.9 + 0.1 * shade : 0.55 + 0.6 * shade;
  const c = miniMapRampRgb(height);
  return [clampByte(c[0] * k), clampByte(c[1] * k), clampByte(c[2] * k)];
}

/** At most so many nodes per axis are read for one pixel */
const MAX_SAMPLES = 4;

/**
 * The mean height of the nodes under each pixel (a pixel covers 2.5 x 2.5 nodes of a 5120 m planet at 2048 px),
 * row-major, row 0 is the north edge. With fewer nodes than pixels the height runs smoothly from node to node,
 * otherwise the nodes show as a grid in the hill shade.
 */
export function miniMapHeights(nodeHeight: (nodeX: number, nodeY: number) => number, nodesX: number, nodesY: number,
                               width: number, height: number): Float32Array {
  const heights = new Float32Array(width * height);
  if (nodesX < width || nodesY < height) {
    for (let py = 0; py < height; py++) {
      const y = Math.min(nodesY - 1, (height - py - 0.5) * nodesY / height), ny = Math.floor(y), nextY = Math.min(nodesY - 1, ny + 1), ty = y - ny;
      for (let px = 0; px < width; px++) {
        const x = Math.min(nodesX - 1, (px + 0.5) * nodesX / width), nx = Math.floor(x), nextX = Math.min(nodesX - 1, nx + 1), tx = x - nx;
        const south = nodeHeight(nx, ny) * (1 - tx) + nodeHeight(nextX, ny) * tx;
        const north = nodeHeight(nx, nextY) * (1 - tx) + nodeHeight(nextX, nextY) * tx;
        heights[py * width + px] = south * (1 - ty) + north * ty;
      }
    }
    return heights;
  }
  for (let py = 0; py < height; py++) {
    const y0 = Math.floor((height - 1 - py) * nodesY / height);
    const y1 = Math.max(y0 + 1, Math.floor((height - py) * nodesY / height));
    const yStep = Math.max(1, Math.ceil((y1 - y0) / MAX_SAMPLES));
    for (let px = 0; px < width; px++) {
      const x0 = Math.floor(px * nodesX / width);
      const x1 = Math.max(x0 + 1, Math.floor((px + 1) * nodesX / width));
      const xStep = Math.max(1, Math.ceil((x1 - x0) / MAX_SAMPLES));
      let sum = 0, n = 0;
      for (let ny = y0; ny < y1; ny += yStep) {
        for (let nx = x0; nx < x1; nx += xStep) {
          sum += nodeHeight(nx, ny);
          n++;
        }
      }
      heights[py * width + px] = sum / n;
    }
  }
  return heights;
}

/**
 * Fills RGBA pixels for a height field of width x height pixels (row 0 = north edge).
 * @param heights mean height per pixel, row-major, row 0 at the top (north)
 * @param metresPerPixel ground size of one pixel, for the slope
 */
export function shadeMiniMap(heights: Float32Array, width: number, height: number, metresPerPixel: number, rgba: Uint8ClampedArray): void {
  const at = (x: number, y: number) => heights[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const slopeX = (at(px + 1, py) - at(px - 1, py)) / (2 * metresPerPixel);
      // Rows run southwards, world y northwards.
      const slopeY = (at(px, py - 1) - at(px, py + 1)) / (2 * metresPerPixel);
      const rgb = miniMapRgb(at(px, py), slopeX, slopeY);
      const o = (py * width + px) * 4;
      rgba[o] = rgb[0];
      rgba[o + 1] = rgb[1];
      rgba[o + 2] = rgb[2];
      rgba[o + 3] = 255;
    }
  }
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}
