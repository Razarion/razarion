import {TerrainKind} from '../../../../../../../src/app/game/renderer/tile-ground-compute';
import {HeightMap, TILE_NODES} from '../../../../../../../src/app/editor/terrain-editor/height-map';
import {miniMapRgb} from '../../../../../../../src/app/editor/terrain-editor/mini-map-shading';
import {PlanetMapView} from '../planet-map-view';

/** Below this (pixels per metre) the minimap shows as much as the tiles would */
const MIN_SCALE = 0.25;
/** How long one frame may draw tiles (ms): the rest comes with the next ones */
const FRAME_TIME = 14;
/** The ground units can not drive on */
const STEEP_RGB = [150, 30, 20];
const STEEP_PART = 0.5;

/** The ground drawn from its heights, a pixel per metre, in images of a tile each that are made when they are seen */
export class TerrainLayer {
  private readonly tiles = new Map<number, HTMLCanvasElement>();
  private readonly outdated = new Set<number>();
  private steep = true;

  clear(): void {
    this.tiles.clear();
    this.outdated.clear();
  }

  /** The neighbours are shaded by the heights along the edge as well */
  invalidate(map: HeightMap, tiles: Iterable<number>): void {
    for (const tile of tiles) {
      const tx = tile % map.tilesX, ty = Math.floor(tile / map.tilesX);
      for (let y = Math.max(0, ty - 1); y <= Math.min(map.tilesY - 1, ty + 1); y++) {
        for (let x = Math.max(0, tx - 1); x <= Math.min(map.tilesX - 1, tx + 1); x++) {
          this.outdated.add(y * map.tilesX + x);
        }
      }
    }
  }

  /** Returns false if there is more to draw with the next frame */
  draw(ctx: CanvasRenderingContext2D, view: PlanetMapView, map: HeightMap, steep: boolean): boolean {
    if (steep !== this.steep) {
      this.steep = steep;
      this.clear();
    }
    const from = view.toGame({x: 0, y: view.height}), to = view.toGame({x: view.width, y: 0});
    const end = performance.now() + FRAME_TIME;
    let complete = true;
    ctx.imageSmoothingEnabled = view.scale < 1;
    for (let ty = Math.max(0, Math.floor(from.y / TILE_NODES)); ty < map.tilesY && ty * TILE_NODES < to.y; ty++) {
      for (let tx = Math.max(0, Math.floor(from.x / TILE_NODES)); tx < map.tilesX && tx * TILE_NODES < to.x; tx++) {
        const tile = ty * map.tilesX + tx;
        if (view.scale < MIN_SCALE && !this.outdated.has(tile) && !this.tiles.has(tile)) {
          continue;
        }
        if (this.outdated.has(tile) || !this.tiles.has(tile)) {
          if (performance.now() < end) {
            this.render(map, tile);
          } else {
            complete = false;
          }
        }
        const image = this.tiles.get(tile);
        if (image) {
          // On whole pixels, otherwise there are seams between the tiles
          const a = view.toCanvas({x: tx * TILE_NODES, y: (ty + 1) * TILE_NODES}), b = view.toCanvas({x: (tx + 1) * TILE_NODES, y: ty * TILE_NODES});
          const x = Math.round(a.x), y = Math.round(a.y);
          ctx.drawImage(image, x, y, Math.round(b.x) - x, Math.round(b.y) - y);
        }
      }
    }
    ctx.imageSmoothingEnabled = true;
    return complete;
  }

  private render(map: HeightMap, tile: number): void {
    let canvas = this.tiles.get(tile);
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = canvas.height = TILE_NODES;
      this.tiles.set(tile, canvas);
    }
    this.outdated.delete(tile);
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(TILE_NODES, TILE_NODES);
    const x0 = tile % map.tilesX * TILE_NODES, y0 = Math.floor(tile / map.tilesX) * TILE_NODES;
    for (let y = 0; y < TILE_NODES; y++) {
      for (let x = 0; x < TILE_NODES; x++) {
        const nx = x0 + x, ny = y0 + y;
        const rgb = miniMapRgb(map.nodeHeight(nx, ny),
          (map.nodeHeight(nx + 1, ny) - map.nodeHeight(nx - 1, ny)) / 2, (map.nodeHeight(nx, ny + 1) - map.nodeHeight(nx, ny - 1)) / 2);
        const part = this.steep && map.kindAt(nx, ny) === TerrainKind.BLOCKED ? STEEP_PART : 0;
        // The first row of the image is the north edge
        const o = ((TILE_NODES - 1 - y) * TILE_NODES + x) * 4;
        for (let i = 0; i < 3; i++) {
          image.data[o + i] = rgb[i] * (1 - part) + STEEP_RGB[i] * part;
        }
        image.data[o + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
}
