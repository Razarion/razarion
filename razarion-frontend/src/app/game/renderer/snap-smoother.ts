import {Vector3} from "@babylonjs/core/Maths/math.vector";

/**
 * Lets a unit glide out of a correction instead of jumping.
 * <p>
 * The worker drives the units on its own and the server puts them right every 2 s. Where the two
 * went apart - units shoving each other in a crowd, an arrival that ended elsewhere - the next
 * position lies metres off the way the unit was going, and the glide of one tick (~100 ms) showed
 * that as a twitch: 3-7 m in a group drive, most visible when a group set off (local test
 * 2026-12-06, [SyncSnap] with the tick info on time).
 * <p>
 * A position more than {@link #MIN_CORRECTION_M} off the continuation of the last step is a
 * correction - sideways, ahead, or back beyond a stop. Slowing down along the way, to a stop at
 * most, is driving. The unit stays where it is drawn and the offset fades out over a few hundred
 * milliseconds while it drives on. Positions far beyond that are set by the caller, not glided
 * (TELEPORT_DISTANCE).
 * <p>
 * The first version took only deviations of 1.5 m and one and a half steps (2.55 m for a Viper at
 * full speed) as corrections, to keep stops out: the many smaller ones still twitched - [SyncSnap]
 * logs only from 3 m on (local test 2026-12-06).
 */
export class SnapSmoother {
  /** Below this a deviation is driving, not a correction: a turn, a step of the crowd. */
  static readonly MIN_CORRECTION_M = 0.5;
  /** A step older than this says nothing about the next one: the unit stood still meanwhile. */
  static readonly STALE_STEP_MILLIS = 400;
  /** The offset falls to 1/e in this time: ~95 % gone after three times this. */
  static readonly FADE_MILLIS = 130;

  private lastTarget: Vector3 | null = null;
  private lastStep: Vector3 | null = null;
  private lastTime = 0;
  private offset: Vector3 | null = null;
  private offsetStart = 0;

  /**
   * @return how far the target lies off where the unit was going if it is a correction, else null.
   * The caller moves the start of its glide by this, so the drawn position (glide + offset) does
   * not move at this instant.
   */
  onTarget(target: Vector3, now: number): Vector3 | null {
    let correction: Vector3 | null = null;
    if (this.lastTarget) {
      const step = this.lastStep && now - this.lastTime <= SnapSmoother.STALE_STEP_MILLIS ? this.lastStep : Vector3.Zero();
      const deviation = target.subtract(this.lastTarget.add(step));
      if (SnapSmoother.isCorrection(deviation, step)) {
        this.offset = this.offsetAt(now).subtract(deviation);
        this.offsetStart = now;
        correction = deviation;
      }
      // The step it drove, without the correction: that is no pace to go on with
      this.lastStep = correction ? step : target.subtract(this.lastTarget);
    }
    this.lastTarget = target.clone();
    this.lastTime = now;
    return correction;
  }

  /**
   * Splits the deviation along the last step and across it. Along it, anything from 0 down to minus
   * the step is slowing down - braking, a stop, also a sudden one.
   */
  static isCorrection(deviation: Vector3, step: Vector3): boolean {
    const stepLength = step.length();
    if (stepLength < 1e-6) {
      return deviation.length() > SnapSmoother.MIN_CORRECTION_M;
    }
    const along = Vector3.Dot(deviation, step) / stepLength;
    const across = Math.sqrt(Math.max(0, deviation.lengthSquared() - along * along));
    const outsideSlowingDown = along > 0 ? along : Math.max(0, -along - stepLength);
    return Math.hypot(outsideSlowingDown, across) > SnapSmoother.MIN_CORRECTION_M;
  }

  /** What to add to the glided position at this time, zero once faded. */
  offsetAt(now: number): Vector3 {
    if (!this.offset) {
      return Vector3.Zero();
    }
    const factor = Math.exp(-(now - this.offsetStart) / SnapSmoother.FADE_MILLIS);
    if (factor < 0.01) {
      this.offset = null;
      return Vector3.Zero();
    }
    return this.offset.scale(factor);
  }

  /** The unit was set somewhere (appeared, teleported): nothing to glide out of. */
  reset(target: Vector3, now: number): void {
    this.offset = null;
    this.lastStep = null;
    this.lastTarget = target.clone();
    this.lastTime = now;
  }
}
