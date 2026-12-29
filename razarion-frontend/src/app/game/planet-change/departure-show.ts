import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Diplomacy} from '../../gwtangular/GwtAngularFacade';
import {BabylonBaseItemImpl} from '../renderer/babylon-base-item.impl';
import {BabylonRenderServiceAccessImpl} from '../renderer/babylon-render-service-access-impl.service';
import {BabylonSpawnEffect} from '../renderer/babylon-spawn-effect';

/**
 * The end of a planet: the camera goes to the player's units, beams of light pick them up one after
 * the other, then it rises and shows what he leaves behind. The new planet starts with the same beam
 * bringing his builder down.
 * <p>
 * The server keeps the base for ServerGameEngineControl.DEPARTURE_MILLIS (10 s) for it; the show has
 * to be over by then. Timed with timeouts, not frames: in a tab in the background no frame comes, and
 * the dialog after the show must come all the same.
 */
export class DepartureShow {
  /** "Quest passed" has the picture first; the units just unloaded are drawn in this time, too. */
  static readonly SPLASH_MS = 1100;
  private static readonly FLIGHT_MS = 900;
  /** Units further from the middle of the picture are not part of it: other shore, other base. */
  private static readonly REACH = 60;
  private static readonly MAX_UNITS = 10;
  private static readonly STAGGER_MS = 170;
  /** Units this close go up in one beam: a beam each for six Vipers side by side was one white pillar. */
  private static readonly GROUP_RADIUS = 6;
  /** The beam needs to strike and widen before the unit leaves the ground. */
  private static readonly LIFT_DELAY_MS = 350;
  private static readonly LIFT_MS = 1100;
  private static readonly LIFT_HEIGHT = 22;
  private static readonly RISE_MS = 2200;
  /**
   * The target island (33 m) and the water around it. Higher needs many more tiles: at 130 the
   * picture had holes while they were built (local test 2026-12-29).
   */
  private static readonly RISE_DISTANCE = 60;

  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private riseFrame: number | null = null;
  private stopped = false;

  constructor(private renderService: BabylonRenderServiceAccessImpl) {
  }

  /** Calls done once, when the show is over. Not after stop(). */
  play(done: () => void): void {
    this.after(DepartureShow.SPLASH_MS, () => {
      const units = this.attempt(() => this.unitsInPicture()) ?? [];
      if (units.length === 0) {
        this.rise(done);
        return;
      }
      this.attempt(() => {
        const {x, y} = DepartureShow.middleOf(units.map(unit => unit.getContainer().position));
        void this.renderService.flyViewFieldCenter(x, y);
      });
      this.after(DepartureShow.FLIGHT_MS, () => {
        let next = 0;
        DepartureShow.groups(units, unit => unit.getContainer().position).forEach(group => {
          const first = next;
          next += group.length;
          this.after(first * DepartureShow.STAGGER_MS, () => this.attempt(() => this.pickUp(group)));
        });
        this.after(DepartureShow.pickUpMs(units.length), () => this.rise(done));
      });
    });
  }

  /** The player skips it. Beams already standing run out by themselves. */
  stop(): void {
    this.stopped = true;
    this.timers.forEach(timer => clearTimeout(timer));
    this.timers.clear();
    if (this.riseFrame !== null) {
      cancelAnimationFrame(this.riseFrame);
      this.riseFrame = null;
    }
  }

  /** From the first beam until the last unit is gone. */
  static pickUpMs(units: number): number {
    return (units - 1) * DepartureShow.STAGGER_MS + DepartureShow.LIFT_DELAY_MS + DepartureShow.LIFT_MS;
  }

  /** The longest it takes until the dialog; the server must keep the base for longer. */
  static maxMs(): number {
    return DepartureShow.SPLASH_MS + DepartureShow.FLIGHT_MS + DepartureShow.pickUpMs(DepartureShow.MAX_UNITS)
      + DepartureShow.RISE_MS;
  }

  /** Of points on the ground (x, z), in game coordinates. */
  static middleOf(points: { x: number, z: number }[]): { x: number, y: number } {
    return {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.z, 0) / points.length
    };
  }

  /** How high the unit is, 0 to 1: it comes off the ground slowly and is gone fast. */
  static height(elapsedMs: number): number {
    const t = Math.min(1, Math.max(0, elapsedMs / DepartureShow.LIFT_MS));
    return t * t * t;
  }

  /** The player's units (not buildings) around the middle of the picture, nearest first. */
  private unitsInPicture(): BabylonBaseItemImpl[] {
    const middle = this.renderService.setupCenterTerrainPosition();
    if (!middle) {
      return [];
    }
    const distance = (unit: BabylonBaseItemImpl) =>
      Math.hypot(unit.getContainer().position.x - middle.x, unit.getContainer().position.z - middle.z);
    return this.renderService.getBabylonBaseItemsByDiplomacy(Diplomacy.OWN)
      .filter(item => item.getBaseItemType().getPhysicalAreaConfig().fulfilledMovable())
      .filter(unit => distance(unit) <= DepartureShow.REACH)
      .sort((a, b) => distance(a) - distance(b))
      .slice(0, DepartureShow.MAX_UNITS);
  }

  /** Each unit not yet in a group takes along the ones around it. The order stays: the nearest first. */
  static groups<T>(units: T[], positionOf: (unit: T) => { x: number, z: number }): T[][] {
    const groups: T[][] = [];
    for (const unit of units) {
      const position = positionOf(unit);
      const near = groups.find(group => {
        const first = positionOf(group[0]);
        return Math.hypot(first.x - position.x, first.z - position.z) <= DepartureShow.GROUP_RADIUS;
      });
      if (near) {
        near.push(unit);
      } else {
        groups.push([unit]);
      }
    }
    return groups;
  }

  /** One beam, the units in it go up one after the other. */
  private pickUp(units: BabylonBaseItemImpl[]): void {
    const positions = units.map(unit => unit.getContainer().position);
    const {x, y} = DepartureShow.middleOf(positions);
    let left = units.length;
    BabylonSpawnEffect.playPickUp(this.renderService.getScene(), new Vector3(x, positions[0].y, y), () => left <= 0);
    units.forEach((unit, i) => this.lift(unit, DepartureShow.LIFT_DELAY_MS + i * DepartureShow.STAGGER_MS, x, y,
      () => left--));
  }

  /** Draws the unit up, and into the middle of the beam at (x, z). */
  private lift(unit: BabylonBaseItemImpl, delayMs: number, x: number, z: number, gone: () => void): void {
    const scene = this.renderService.getScene();
    const container = unit.getContainer();
    const ground = container.position.clone();
    const scaling = container.scaling.clone();
    const start = performance.now();
    const observer = scene.onBeforeRenderObservable.add(() => {
      const elapsed = performance.now() - start - delayMs;
      if (container.isDisposed() || elapsed >= DepartureShow.LIFT_MS) {
        gone();
        scene.onBeforeRenderObservable.remove(observer);
        if (!container.isDisposed()) {
          container.setEnabled(false);
        }
        return;
      }
      // Every frame from the start: the unit's own glide may still set its position
      const lift = DepartureShow.height(elapsed);
      container.position.set(ground.x + (x - ground.x) * lift, ground.y + lift * DepartureShow.LIFT_HEIGHT,
        ground.z + (z - ground.z) * lift);
      // Drawn out into the beam at the end
      const thin = 1 - 0.8 * lift;
      container.scaling.set(scaling.x * thin, scaling.y * (1 + lift), scaling.z * thin);
    });
  }

  /** The camera goes up over the spot it looks at. */
  private rise(done: () => void): void {
    this.after(DepartureShow.RISE_MS, done);
    const from = this.renderService.getCameraTerrainDistance();
    const to = Math.max(from, DepartureShow.RISE_DISTANCE);
    const start = performance.now();
    const step = () => {
      this.riseFrame = null;
      if (this.stopped) {
        return;
      }
      const t = Math.min(1, (performance.now() - start) / DepartureShow.RISE_MS);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      this.attempt(() => this.renderService.setCameraTerrainDistanceAt(from + (to - from) * eased, 0, 0));
      if (t < 1) {
        this.riseFrame = requestAnimationFrame(step);
      }
    };
    this.riseFrame = requestAnimationFrame(step);
  }

  private after(ms: number, action: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      action();
    }, ms);
    this.timers.add(timer);
  }

  /** What fails here costs a picture, never the way to the next planet. */
  private attempt<T>(action: () => T): T | null {
    try {
      return action();
    } catch (e) {
      console.error('Departure show', e);
      return null;
    }
  }
}
