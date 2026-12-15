/**
 * The build progress a factory shows between two engine ticks.
 * <p>
 * The engine reports the progress ten times a second. Drawn as it came, platform, scan plate and the
 * unit on them rose in steps - 5 % each for a Viper, whatever the frame rate (playtest 2026-12-13).
 * Driving units always glided from tick to tick, the factory did not.
 * <p>
 * Aims one step ahead of the reported progress: the server creates the unit in the tick the progress
 * reaches 1, so the client never sees that last step. Aiming at the reported value, the preview would
 * be taken away at about 94 %.
 */
export class FactoryProgressGlide {
  /** Furthest the display runs ahead of the engine. Also what a catch-up after a gap must not exceed. */
  static readonly MAX_AHEAD = 0.05;

  private from = 0;
  private target = 0;
  private reported = 0;
  private startedAt = 0;
  private glideMillis = 1;

  /** A new unit, or a factory that comes into view while building: shown as it is, no glide up to it. */
  start(progress: number, now: number): void {
    this.from = this.target = this.reported = progress;
    this.startedAt = now;
  }

  /** The progress of an engine tick. Never takes the display back: it waits until the engine is there. */
  onTick(progress: number, now: number, glideMillis: number): void {
    const shown = this.valueAt(now);
    // No step, no running ahead: a factory out of Razarion stands still
    const ahead = Math.min(FactoryProgressGlide.MAX_AHEAD, Math.max(0, progress - this.reported));
    this.reported = progress;
    const target = Math.max(shown, Math.min(1, progress + ahead));
    if (target === this.target) {
      return; // already on the way there: started anew every tick it would never arrive
    }
    this.from = shown;
    this.target = target;
    this.startedAt = now;
    this.glideMillis = glideMillis;
  }

  valueAt(now: number): number {
    const t = Math.min(1, Math.max(0, (now - this.startedAt) / this.glideMillis));
    return this.from + (this.target - this.from) * t;
  }

  /** The engine has reported the unit as built and the display has got there. */
  isFinishedAt(now: number): boolean {
    return this.reported >= 1 && this.valueAt(now) >= 1;
  }
}
