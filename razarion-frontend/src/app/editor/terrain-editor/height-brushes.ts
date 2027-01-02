import {coastHeight, erode, falloffWeight, fixBoundary, terraceHeight, waterlineDistance} from './brushes/brush-maths';
import {HeightmapStamp} from './brushes/heightmap-stamp';
import {PerlinNoise} from './brushes/perlin-noise';
import {HeightGrid, HeightMap} from './height-map';

/** The height brushes on the map of the studio. They are round. */
export type HeightTool = 'raise' | 'smooth' | 'level' | 'terrace' | 'noise' | 'mountain' | 'erosion' | 'coast' | 'boundary';

/** The sizes are diameters (m), the strengths of all but raise a part of 1 */
export interface HeightBrushes {
  /** strength is in metres per dab */
  raise: { size: number, strength: number, falloff: number };
  smooth: { size: number, strength: number, kernel: number };
  /** height null: the one where the stroke begins */
  level: { size: number, strength: number, falloff: number, height: number | null };
  terrace: { size: number, strength: number, falloff: number, step: number, round: boolean };
  noise: { size: number, amplitude: number, zoom: number, octaves: number, seed: number };
  mountain: { size: number, preset: string, height: number, rotation: number, seed: number };
  erosion: { size: number, strength: number, iterations: number, erosionRate: number, depositionRate: number };
  coast: { size: number, strength: number, beachWidth: number, landHeight: number, underwaterWidth: number, underwaterDepth: number };
  /** Cliffs in the water become passable */
  boundary: { size: number, strength: number, iterations: number };
}

export function defaultHeightBrushes(): HeightBrushes {
  return {
    raise: {size: 40, strength: 0.5, falloff: 0.8},
    smooth: {size: 30, strength: 0.5, kernel: 5},
    level: {size: 40, strength: 1, falloff: 0.5, height: null},
    terrace: {size: 80, strength: 0.5, falloff: 0.7, step: 4, round: false},
    noise: {size: 100, amplitude: 2, zoom: 50, octaves: 4, seed: 42},
    mountain: {size: 140, preset: 'peak', height: 35, rotation: 0, seed: 1},
    erosion: {size: 100, strength: 0.5, iterations: 100, erosionRate: 0.3, depositionRate: 0.3},
    coast: {size: 100, strength: 0.7, beachWidth: 10, landHeight: 0.3, underwaterWidth: 15, underwaterDepth: 1.5},
    boundary: {size: 100, strength: 0.5, iterations: 3}
  };
}

/** These work once per click, the others along the whole stroke */
const PER_CLICK: HeightTool[] = ['noise', 'mountain', 'erosion', 'coast', 'boundary'];

export function isPerClick(tool: HeightTool): boolean {
  return PER_CLICK.includes(tool);
}

export interface Dab {
  x: number;
  y: number;
  /** Lowers instead of raising */
  lower: boolean;
  /** The height (m) where the stroke began */
  startHeight: number;
}

/** One dab of the brush. Returns the tiles that changed. */
export function applyHeightBrush(map: HeightMap, tool: HeightTool, brushes: HeightBrushes, dab: Dab): Set<number> {
  const radius = brushes[tool].size / 2;
  const margin = tool === 'smooth' ? Math.ceil(brushes.smooth.kernel) : 0;
  const x0 = Math.floor(dab.x - radius) - margin, y0 = Math.floor(dab.y - radius) - margin;
  const grid = map.read(x0, y0, Math.ceil(dab.x + radius) + margin - x0 + 1, Math.ceil(dab.y + radius) + margin - y0 + 1);
  const newHeight = heightFunction(grid, tool, brushes, dab);
  if (!newHeight) {
    return new Set();
  }
  const data = grid.data.slice();
  for (let i = 0; i < data.length; i++) {
    const nx = x0 + i % grid.width, ny = y0 + Math.floor(i / grid.width);
    const t = Math.hypot(nx - dab.x, ny - dab.y) / radius;
    if (t < 1) {
      data[i] = newHeight(grid.data[i], t, nx, ny, i);
    }
  }
  return map.write({...grid, data});
}

/** From the height of a node, its distance from the centre (0 to 1), its place and its index in the grid */
type HeightFunction = (height: number, t: number, nx: number, ny: number, index: number) => number;

/** null: there is nothing to do here */
function heightFunction(grid: HeightGrid, tool: HeightTool, brushes: HeightBrushes, dab: Dab): HeightFunction | null {
  switch (tool) {
    case 'raise': {
      const {strength, falloff} = brushes.raise;
      return (h, t) => h + (dab.lower ? -strength : strength) * falloffWeight(t, falloff);
    }
    case 'smooth': {
      const {strength, kernel} = brushes.smooth;
      const mean = gaussian(grid, kernel);
      return (h, t, _x, _y, i) => h + (mean(i) - h) * strength * (1 - t);
    }
    case 'level': {
      const {strength, falloff, height} = brushes.level;
      return (h, t) => h + ((height ?? dab.startHeight) - h) * strength * falloffWeight(t, falloff);
    }
    case 'terrace': {
      const {strength, falloff, step, round} = brushes.terrace;
      return (h, t) => h + (terraceHeight(h, step, round) - h) * strength * falloffWeight(t, falloff);
    }
    case 'noise': {
      const {amplitude, zoom, octaves, seed} = brushes.noise;
      const noise = new PerlinNoise(seed);
      return (h, t, x, y) => h + noise.fbm(x / zoom, y / zoom, octaves) * amplitude * falloffWeight(t, 1);
    }
    case 'mountain': {
      const {size, preset, height, rotation, seed} = brushes.mountain;
      const stamp = stampOf(preset, seed);
      const cos = Math.cos(-rotation * Math.PI / 180), sin = Math.sin(-rotation * Math.PI / 180);
      // Only raises: its foot is at 0 m
      return (h, _t, x, y) => {
        const dx = (x - dab.x) / size, dy = (y - dab.y) / size;
        const up = stamp.sample(dx * cos - dy * sin + 0.5, dx * sin + dy * cos + 0.5) * height;
        return up > 0 ? Math.max(h, up) : h;
      };
    }
    case 'erosion': {
      const {strength} = brushes.erosion;
      const eroded = grid.data.slice();
      erode(eroded, grid.width, grid.height, brushes.erosion);
      return (h, t, _x, _y, i) => h + (eroded[i] - h) * strength * (1 - t);
    }
    case 'coast': {
      const {strength} = brushes.coast;
      const distance = waterlineDistance(grid.data, new Uint8Array(grid.data.length).fill(1), grid.width, grid.height);
      return distance && ((h, t, _x, _y, i) => h + (coastHeight(distance[i], brushes.coast) - h) * strength * (1 - t));
    }
    case 'boundary': {
      const {strength, iterations} = brushes.boundary;
      const fixed = fixBoundary(grid.data, grid.width, grid.height, strength, iterations);
      return (h, t, _x, _y, i) => h + (fixed[i] - h) * (1 - t);
    }
  }
}

/** The mean height around a node of the grid, the nearer the more it counts */
function gaussian(grid: HeightGrid, radius: number): (index: number) => number {
  const r = Math.ceil(radius);
  const near: { dx: number, dy: number, weight: number }[] = [];
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const square = dx * dx + dy * dy;
      if (square <= radius * radius) {
        near.push({dx, dy, weight: Math.exp(-square / (radius * radius / 2))});
      }
    }
  }
  return index => {
    const x = index % grid.width, y = Math.floor(index / grid.width);
    let sum = 0, total = 0;
    for (const n of near) {
      const nx = x + n.dx, ny = y + n.dy;
      if (nx >= 0 && ny >= 0 && nx < grid.width && ny < grid.height) {
        sum += grid.data[ny * grid.width + nx] * n.weight;
        total += n.weight;
      }
    }
    return sum / total;
  };
}

let lastStamp: { key: string, stamp: HeightmapStamp } | null = null;

/** Making one takes a moment, and the next click mostly wants the same */
function stampOf(preset: string, seed: number): HeightmapStamp {
  const key = `${preset}|${seed}`;
  if (lastStamp?.key !== key) {
    lastStamp = {key, stamp: new HeightmapStamp(preset, seed)};
  }
  return lastStamp.stamp;
}
