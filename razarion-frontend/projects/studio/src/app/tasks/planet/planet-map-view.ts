import {Point} from '../../../../../../src/app/editor/region-map/region-map-model';

/** The piece of the planet the canvas shows: game coordinates (y to the north) to canvas pixels and back. */
export class PlanetMapView {
  width = 1;
  height = 1;
  /** Game coordinates in the middle of the canvas */
  private center: Point = {x: 0, y: 0};
  /** CSS pixels per metre */
  scale = 1;

  toCanvas(p: Point): Point {
    return {x: (p.x - this.center.x) * this.scale + this.width / 2, y: this.height / 2 - (p.y - this.center.y) * this.scale};
  }

  toGame(p: Point): Point {
    return {x: (p.x - this.width / 2) / this.scale + this.center.x, y: (this.height / 2 - p.y) / this.scale + this.center.y};
  }

  /** Zooms and keeps the game point under the given pixel where it is */
  zoom(factor: number, at: Point, minScale: number): void {
    const before = this.toGame(at);
    this.scale = Math.min(20, Math.max(minScale, this.scale * factor));
    const after = this.toGame(at);
    this.center = {x: this.center.x + before.x - after.x, y: this.center.y + before.y - after.y};
  }

  moveBy(dx: number, dy: number): void {
    this.center = {x: this.center.x - dx / this.scale, y: this.center.y + dy / this.scale};
  }

  /** Shows the box right of the first left pixels, which something covers */
  fit(x1: number, y1: number, x2: number, y2: number, left: number): void {
    const width = Math.max(this.width / 2, this.width - left);
    this.scale = Math.min(width / Math.max(1, x2 - x1), this.height / Math.max(1, y2 - y1));
    this.center = {x: (x1 + x2) / 2 - (this.width - width) / 2 / this.scale, y: (y1 + y2) / 2};
  }

  centerOn(p: Point): void {
    this.center = {x: p.x, y: p.y};
  }

  /** Inside the canvas, margin pixels away from its edge */
  shows(p: Point, margin: number): boolean {
    const c = this.toCanvas(p);
    return c.x > margin && c.y > margin && c.x < this.width - margin && c.y < this.height - margin;
  }
}
