import {TerrainKind, terrainKind} from '../../../game/renderer/tile-ground-compute';

/** What the height brushes (height-brushes.ts) calculate. Grids are row-major with one node per metre. */

/**
 * Smooth radial falloff in [0,1]. t is the distance from the centre as a part of the radius. An inner plateau of
 * ratio (1 - falloff) stays at full weight, then a smoothstep curve eases to zero at the edge. falloff=0 is a hard
 * flat disc, falloff=1 a smooth dome.
 */
export function falloffWeight(t: number, falloff: number): number {
  if (t >= 1) {
    return 0;
  }
  const plateau = 1 - falloff;
  if (t <= plateau || t <= 0) {
    return 1;
  }
  return 1 - smoothstep((t - plateau) / falloff);
}

export function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Cliffs that stand in the water are neither land nor water: nothing gets past them. Where such a square metre
 * touches water, this raises the nodes in the water to just above it and evens out the cliff, a few times over.
 * Returns the new heights.
 */
export function fixBoundary(heights: Float32Array, width: number, height: number, strength: number, iterations: number): Float32Array {
  const grid = heights.slice();
  const quadsX = width - 1, quadsY = height - 1;
  const nodesOf = (quad: number) => {
    const node = Math.floor(quad / quadsX) * width + quad % quadsX;
    return [node, node + 1, node + width, node + width + 1];
  };
  for (let pass = 0; pass < iterations; pass++) {
    const kinds = new Uint8Array(quadsX * quadsY);
    for (let quad = 0; quad < kinds.length; quad++) {
      const [bl, br, tl, tr] = nodesOf(quad);
      kinds[quad] = terrainKind(grid[bl], grid[br], grid[tr], grid[tl]);
    }
    const cliffs = new Set<number>(), wet = new Set<number>();
    kinds.forEach((kind, quad) => {
      if (kind !== TerrainKind.BLOCKED) {
        return;
      }
      const x = quad % quadsX;
      [x > 0 ? quad - 1 : -1, x < quadsX - 1 ? quad + 1 : -1, quad - quadsX, quad + quadsX]
        .filter(next => next >= 0 && next < kinds.length && kinds[next] === TerrainKind.WATER)
        .forEach(next => {
          cliffs.add(quad);
          nodesOf(next).forEach(node => wet.add(node));
        });
    });
    if (cliffs.size === 0) {
      break;
    }
    wet.forEach(node => grid[node] += Math.max(0, SHORE_HEIGHT - grid[node]) * strength);
    cliffs.forEach(quad => {
      const nodes = nodesOf(quad);
      const mean = nodes.reduce((sum, node) => sum + grid[node], 0) / 4;
      nodes.forEach(node => grid[node] += (mean - grid[node]) * strength);
    });
  }
  return grid;
}

/** Just above the water (m) */
const SHORE_HEIGHT = 0.1;

/**
 * The height of the terrace a height belongs to. Round: the fractional part goes through smoothstep, so that the
 * risers stay ramps; otherwise it snaps to the nearest level, with flat benches and sharp risers.
 */
export function terraceHeight(height: number, step: number, round: boolean): number {
  const ratio = height / step;
  if (!round) {
    return Math.round(ratio) * step;
  }
  const base = Math.floor(ratio);
  return (base + smoothstep(ratio - base)) * step;
}

export interface ErosionValues {
  /** Water drops */
  iterations: number;
  erosionRate: number;
  depositionRate: number;
}

/** Changes the grid as rain would: hydraulic erosion, drop by drop */
export function erode(grid: Float32Array, gridW: number, gridH: number, values: ErosionValues): void {
  // Simulate hydraulic erosion: drop N water droplets
  const maxSteps = 64;
  const gravity = 4;
  const evaporation = 0.02;
  const minSlope = 0.01;

  for (let iter = 0; iter < values.iterations; iter++) {
    // Random start position within the brush area
    let px = Math.random() * (gridW - 2) + 1;
    let pz = Math.random() * (gridH - 2) + 1;
    let dirX = 0, dirZ = 0;
    let speed = 1;
    let water = 1;
    let sediment = 0;

    for (let step = 0; step < maxSteps; step++) {
      const cellX = Math.floor(px);
      const cellZ = Math.floor(pz);
      if (cellX < 1 || cellX >= gridW - 1 || cellZ < 1 || cellZ >= gridH - 1) break;

      // Bilinear interpolation offsets
      const u = px - cellX;
      const v = pz - cellZ;
      const idx00 = cellZ * gridW + cellX;
      const idx10 = idx00 + 1;
      const idx01 = idx00 + gridW;
      const idx11 = idx01 + 1;

      // Current height
      const h00 = grid[idx00];
      const h10 = grid[idx10];
      const h01 = grid[idx01];
      const h11 = grid[idx11];
      const height = h00 * (1 - u) * (1 - v) + h10 * u * (1 - v) + h01 * (1 - u) * v + h11 * u * v;

      // Gradient
      const gradX = (h10 - h00) * (1 - v) + (h11 - h01) * v;
      const gradZ = (h01 - h00) * (1 - u) + (h11 - h10) * u;

      // Update direction with inertia
      dirX = dirX * 0.5 - gradX * gravity;
      dirZ = dirZ * 0.5 - gradZ * gravity;

      const dirLen = Math.sqrt(dirX * dirX + dirZ * dirZ);
      if (dirLen < 0.0001) break;
      dirX /= dirLen;
      dirZ /= dirLen;

      // Move droplet
      const newPx = px + dirX;
      const newPz = pz + dirZ;

      // New height at new position
      const newCellX = Math.floor(newPx);
      const newCellZ = Math.floor(newPz);
      if (newCellX < 0 || newCellX >= gridW - 1 || newCellZ < 0 || newCellZ >= gridH - 1) break;

      const nu = newPx - newCellX;
      const nv = newPz - newCellZ;
      const nIdx00 = newCellZ * gridW + newCellX;
      const newHeight = grid[nIdx00] * (1 - nu) * (1 - nv)
        + grid[nIdx00 + 1] * nu * (1 - nv)
        + grid[nIdx00 + gridW] * (1 - nu) * nv
        + grid[nIdx00 + gridW + 1] * nu * nv;

      const heightDiff = newHeight - height;

      if (heightDiff > 0) {
        // Uphill: deposit sediment
        const deposit = Math.min(sediment, heightDiff);
        sediment -= deposit;
        grid[idx00] += deposit * (1 - u) * (1 - v);
        grid[idx10] += deposit * u * (1 - v);
        grid[idx01] += deposit * (1 - u) * v;
        grid[idx11] += deposit * u * v;
      } else {
        // Downhill: erode
        const slope = Math.max(-heightDiff, minSlope);
        const capacity = slope * speed * water;
        if (sediment > capacity) {
          // Deposit excess
          const deposit = (sediment - capacity) * values.depositionRate;
          sediment -= deposit;
          grid[idx00] += deposit * (1 - u) * (1 - v);
          grid[idx10] += deposit * u * (1 - v);
          grid[idx01] += deposit * (1 - u) * v;
          grid[idx11] += deposit * u * v;
        } else {
          // Erode
          const erode = Math.min((capacity - sediment) * values.erosionRate, -heightDiff);
          sediment += erode;
          grid[idx00] -= erode * (1 - u) * (1 - v);
          grid[idx10] -= erode * u * (1 - v);
          grid[idx01] -= erode * (1 - u) * v;
          grid[idx11] -= erode * u * v;
        }
      }

      speed = Math.sqrt(Math.max(0, speed * speed - heightDiff * gravity));
      water *= (1 - evaporation);
      px = newPx;
      pz = newPz;

      if (water < 0.01) break;
    }
  }
}

/**
 * How far each node is from the waterline (m, in steps along the grid), negative under water.
 * null: no waterline in the grid. Infinity: no way there. count is 0 for nodes that are not to be looked at.
 */
export function waterlineDistance(grid: Float32Array, count: Uint8Array, gridW: number, gridH: number): Float32Array | null {
  // Find waterline contour cells (sign change with neighbor)
  const isContour = new Uint8Array(gridW * gridH);
  let hasContour = false;

  for (let gz = 0; gz < gridH; gz++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = gz * gridW + gx;
      if (count[idx] === 0) continue;
      const h = grid[idx];
      const neighbors = [
        gx > 0 ? idx - 1 : -1,
        gx < gridW - 1 ? idx + 1 : -1,
        gz > 0 ? idx - gridW : -1,
        gz < gridH - 1 ? idx + gridW : -1
      ];
      for (const ni of neighbors) {
        if (ni >= 0 && count[ni] > 0) {
          if ((h >= 0 && grid[ni] < 0) || (h < 0 && grid[ni] >= 0)) {
            isContour[idx] = 1;
            hasContour = true;
            break;
          }
        }
      }
    }
  }

  if (!hasContour) {
    return null;
  }

  // BFS signed distance from contour cells
  const signedDistance = new Float32Array(gridW * gridH);
  signedDistance.fill(Infinity);
  const queue: number[] = [];

  for (let i = 0; i < gridW * gridH; i++) {
    if (isContour[i]) {
      signedDistance[i] = 0;
      queue.push(i);
    }
  }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const gx = idx % gridW;
    const gz = Math.floor(idx / gridW);
    const currentDist = signedDistance[idx];

    const neighbors = [
      gx > 0 ? idx - 1 : -1,
      gx < gridW - 1 ? idx + 1 : -1,
      gz > 0 ? idx - gridW : -1,
      gz < gridH - 1 ? idx + gridW : -1
    ];

    for (const ni of neighbors) {
      if (ni >= 0 && signedDistance[ni] === Infinity && count[ni] > 0) {
        signedDistance[ni] = currentDist + 1;
        queue.push(ni);
      }
    }
  }

  // Apply sign: negative for underwater
  for (let i = 0; i < gridW * gridH; i++) {
    if (grid[i] < 0) {
      signedDistance[i] = -signedDistance[i];
    }
  }
  return signedDistance;
}

export interface CoastValues {
  beachWidth: number;
  underwaterWidth: number;
  landHeight: number;
  underwaterDepth: number;
}

/** From the waterline a beach up to landHeight, and down to underwaterDepth on the other side */
export function coastHeight(signedDistance: number, values: CoastValues): number {
  return signedDistance >= 0
    ? smoothstep(Math.min(signedDistance / values.beachWidth, 1)) * values.landHeight
    : -smoothstep(Math.min(-signedDistance / values.underwaterWidth, 1)) * values.underwaterDepth;
}
