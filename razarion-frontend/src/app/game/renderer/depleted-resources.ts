/** What a depleted spot looks like while it is in the picture. Null from the factory: the ground is not there yet. */
export interface DepletedResourceView {
  /** 1 as it is, 0 gone. */
  setVisibility(visibility: number): void;

  dispose(): void;
}

export interface DepletedResourceWorld {
  inView(x: number, y: number): boolean;

  /** The nearest field that still has Razarion, on or off the screen. */
  nearestResource(x: number, y: number): { x: number, y: number } | null;

  createView(x: number, y: number, radius: number): DepletedResourceView | null;
}

interface Spot {
  x: number;
  y: number;
  radius: number;
  since: number;
  view: DepletedResourceView | null;
}

/**
 * Where a Razarion field was harvested empty. The field used to vanish without a trace while a full one
 * came up beside it: the harvester that had finished its field looked like one refusing to harvest the
 * new one (playtest 2026-12-29).
 * <p>
 * A picture only, in this browser: no item, nothing in the engine or the worker knows about it, so units
 * drive over it, buildings are placed on it and clicks go through to the ground.
 */
export class DepletedResources {
  static readonly LIFETIME_MS = 180_000;
  static readonly FADE_MS = 10_000;
  /**
   * After a reconnect every field is deleted and comes back at once. Until then there is nothing to see,
   * and a field standing on the spot takes the spot away.
   */
  static readonly DELAY_MS = 300;
  static readonly CHECK_MS = 200;
  private spots: Spot[] = [];
  private lastCheck = -Infinity;

  constructor(private world: DepletedResourceWorld) {
  }

  add(x: number, y: number, radius: number, now: number): void {
    this.spots.push({x, y, radius, since: now, view: null});
  }

  /** Every frame; looks at the spots a few times a second. */
  update(now: number): void {
    if (this.spots.length === 0 || now - this.lastCheck < DepletedResources.CHECK_MS) {
      return;
    }
    this.lastCheck = now;
    this.spots = this.spots.filter(spot => this.updateSpot(spot, now));
  }

  count(): number {
    return this.spots.length;
  }

  private updateSpot(spot: Spot, now: number): boolean {
    const age = now - spot.since;
    if (age < DepletedResources.DELAY_MS) {
      return true;
    }
    const nearest = this.world.nearestResource(spot.x, spot.y);
    const taken = nearest !== null && Math.hypot(nearest.x - spot.x, nearest.y - spot.y) < spot.radius * 2;
    if (taken || age >= DepletedResources.LIFETIME_MS) {
      spot.view?.dispose();
      return false;
    }
    if (!this.world.inView(spot.x, spot.y)) {
      spot.view?.dispose();
      spot.view = null;
      return true;
    }
    spot.view ??= this.world.createView(spot.x, spot.y, spot.radius);
    spot.view?.setVisibility(Math.min(1, (DepletedResources.LIFETIME_MS - age) / DepletedResources.FADE_MS));
    return true;
  }
}
