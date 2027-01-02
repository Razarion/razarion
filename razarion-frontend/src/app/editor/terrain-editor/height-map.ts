import {TerrainKind, terrainKind} from '../../game/renderer/tile-ground-compute';

/** See: GWT Java Code TerrainUtil */
export const TILE_NODES = 160;
const TILE_SIZE = TILE_NODES * TILE_NODES;
const HEIGHT_PRECISION = 0.01;
const HEIGHT_MIN = -200;
const HEIGHT_DEFAULT = 0.5;
const UINT16_MAX = 65535;
/** 0 m */
const UINT16_WATER = 20000;

/** Heights (m) of a piece of the planet, row-major from its south-west corner, one node per metre */
export interface HeightGrid {
  x0: number;
  y0: number;
  width: number;
  height: number;
  data: Float32Array;
}

/** What a step changed: the tiles as they were before it */
export type HeightPatch = Map<number, Uint16Array>;

/**
 * The heights of a whole planet while they are edited, as the server stores them: tile after tile, 160 x 160 nodes
 * each. It is changed in place, as a copy per edit would be 50 MB; the tiles an edit touches are kept as they
 * were, for undo and to know what is unsaved.
 */
export class HeightMap {
  readonly tilesX: number;
  readonly tilesY: number;
  readonly nodesX: number;
  readonly nodesY: number;
  private readonly heights: Uint16Array;
  /** The changed tiles as they were read */
  private readonly original: HeightPatch = new Map();
  private step: HeightPatch | null = null;

  /** A map that is too short for the planet is filled up with flat land */
  constructor(heights: Uint16Array, sizeX: number, sizeY: number) {
    this.tilesX = Math.ceil(sizeX / TILE_NODES);
    this.tilesY = Math.ceil(sizeY / TILE_NODES);
    this.nodesX = this.tilesX * TILE_NODES;
    this.nodesY = this.tilesY * TILE_NODES;
    this.heights = HeightMap.fill(heights, this.nodesX * this.nodesY);
  }

  private static fill(heights: Uint16Array, length: number): Uint16Array {
    if (heights.length === length) {
      return heights;
    }
    const filled = new Uint16Array(length).fill(toUint16(HEIGHT_DEFAULT));
    filled.set(heights.subarray(0, length));
    return filled;
  }

  // ===== Reading =====

  /** Beyond the edge the height of the edge */
  nodeHeight(nx: number, ny: number): number {
    return this.heights[this.index(clamp(nx, this.nodesX), clamp(ny, this.nodesY))] * HEIGHT_PRECISION + HEIGHT_MIN;
  }

  contains(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.nodesX && y < this.nodesY;
  }

  /** Between the nodes, null beside the planet */
  heightAt(x: number, y: number): number | null {
    if (!this.contains(x, y)) {
      return null;
    }
    const nx = Math.floor(x), ny = Math.floor(y), u = x - nx, v = y - ny;
    return (this.nodeHeight(nx, ny) * (1 - u) + this.nodeHeight(nx + 1, ny) * u) * (1 - v)
      + (this.nodeHeight(nx, ny + 1) * (1 - u) + this.nodeHeight(nx + 1, ny + 1) * u) * v;
  }

  /** What the engine makes of the square metre at the node */
  kindAt(nx: number, ny: number): TerrainKind {
    return terrainKind(this.nodeHeight(nx, ny), this.nodeHeight(nx + 1, ny), this.nodeHeight(nx + 1, ny + 1), this.nodeHeight(nx, ny + 1));
  }

  read(x0: number, y0: number, width: number, height: number): HeightGrid {
    const data = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        data[y * width + x] = this.nodeHeight(x0 + x, y0 + y);
      }
    }
    return {x0, y0, width, height, data};
  }

  // ===== Editing =====

  /** Everything written until endStep is one step for undo */
  beginStep(): void {
    this.step = new Map();
  }

  /** null if nothing was changed */
  endStep(): HeightPatch | null {
    const step = this.step;
    this.step = null;
    return step && step.size > 0 ? step : null;
  }

  /** Returns the tiles that changed. What is beside the planet is left out. */
  write(grid: HeightGrid): Set<number> {
    const changed = new Set<number>();
    for (let y = Math.max(0, -grid.y0); y < grid.height && grid.y0 + y < this.nodesY; y++) {
      for (let x = Math.max(0, -grid.x0); x < grid.width && grid.x0 + x < this.nodesX; x++) {
        const index = this.index(grid.x0 + x, grid.y0 + y);
        const value = toUint16(grid.data[y * grid.width + x]);
        if (this.heights[index] !== value) {
          this.set(index, value, changed);
        }
      }
    }
    return changed;
  }

  /**
   * Puts the nodes onto the water level whose square metre lies partly above and partly below it, so that the
   * waterline runs along the nodes. Returns the tiles that changed.
   */
  fixWaterLevel(): Set<number> {
    const changed = new Set<number>();
    for (let y = 0; y < this.nodesY - 1; y++) {
      // A node is only written when nothing reads it any more
      let low = this.heights[this.index(0, y)], high = this.heights[this.index(0, y + 1)];
      for (let x = 0; x < this.nodesX - 1; x++) {
        const nextLow = this.heights[this.index(x + 1, y)], nextHigh = this.heights[this.index(x + 1, y + 1)];
        if (low !== UINT16_WATER && Math.min(low, high, nextLow, nextHigh) < UINT16_WATER && Math.max(low, high, nextLow, nextHigh) > UINT16_WATER) {
          this.set(this.index(x, y), UINT16_WATER, changed);
        }
        low = nextLow;
        high = nextHigh;
      }
    }
    return changed;
  }

  hasSize(heights: Uint16Array): boolean {
    return heights.length === this.heights.length;
  }

  /** All heights of the planet, e.g. from a file. Returns the tiles that changed. */
  replaceAll(heights: Uint16Array): Set<number> {
    const changed = new Set<number>();
    heights.forEach((height, index) => {
      if (this.heights[index] !== height) {
        this.set(index, height, changed);
      }
    });
    return changed;
  }

  /** As the server stores them */
  toUint16Array(): Uint16Array {
    return this.heights.slice();
  }

  private set(index: number, value: number, changed: Set<number>): void {
    const tile = Math.floor(index / TILE_SIZE);
    if (!changed.has(tile)) {
      changed.add(tile);
      this.keep(tile);
    }
    this.heights[index] = value;
  }

  private keep(tile: number): void {
    if (this.step?.has(tile) === false) {
      this.step.set(tile, this.copyTile(tile));
    }
    if (!this.original.has(tile)) {
      this.original.set(tile, this.copyTile(tile));
    }
  }

  /** Takes back a step; the last one has to be the first to go */
  undo(patch: HeightPatch): void {
    patch.forEach((heights, tile) => this.heights.set(heights, tile * TILE_SIZE));
  }

  /** The tiles that are not as they were read */
  changedTiles(): number[] {
    return [...this.original].filter(([tile, before]) => before.some((h, i) => h !== this.heights[tile * TILE_SIZE + i])).map(([tile]) => tile);
  }

  /**
   * Puts the edited nodes into the heights that are on the server by now. null: somebody else changed one of them
   * to something else, and nothing may be saved.
   */
  mergeInto(heights: Uint16Array): Uint16Array | null {
    const merged = HeightMap.fill(heights, this.heights.length).slice();
    for (const [tile, before] of this.original) {
      for (let i = 0; i < TILE_SIZE; i++) {
        const index = tile * TILE_SIZE + i;
        const edited = this.heights[index];
        if (edited !== before[i] && merged[index] !== edited) {
          if (merged[index] !== before[i]) {
            return null;
          }
          merged[index] = edited;
        }
      }
    }
    return merged;
  }

  // ===== Tiles =====

  tileAt(nx: number, ny: number): number {
    return Math.floor(ny / TILE_NODES) * this.tilesX + Math.floor(nx / TILE_NODES);
  }

  private copyTile(tile: number): Uint16Array {
    return this.heights.slice(tile * TILE_SIZE, (tile + 1) * TILE_SIZE);
  }

  private index(nx: number, ny: number): number {
    return this.tileAt(nx, ny) * TILE_SIZE + (ny % TILE_NODES) * TILE_NODES + nx % TILE_NODES;
  }
}

function toUint16(height: number): number {
  return Math.min(UINT16_MAX, Math.max(0, Math.round((height - HEIGHT_MIN) / HEIGHT_PRECISION)));
}

function clamp(node: number, count: number): number {
  return Math.min(count - 1, Math.max(0, node));
}
