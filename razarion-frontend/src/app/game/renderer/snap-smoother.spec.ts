import {Vector3} from "@babylonjs/core/Maths/math.vector";
import {SnapSmoother} from './snap-smoother';

describe('SnapSmoother', () => {
  /** A Viper speeding up to 17 m/s (1.7 m a tick) along x. */
  function driving(smoother: SnapSmoother, ticks: number): { x: number, now: number } {
    let x = 0;
    let now = 1000;
    smoother.reset(new Vector3(x, 0, 0), now);
    for (let i = 0; i < ticks; i++) {
      x += Math.min(1.7, 0.3 * (i + 1));
      now += 100;
      expect(smoother.onTarget(new Vector3(x, 0, 0), now)).toBeNull();
    }
    return {x, now};
  }

  it('takes driving as it is', () => {
    const smoother = new SnapSmoother();
    const {now} = driving(smoother, 20);
    expect(smoother.offsetAt(now).length()).toBe(0);
  });

  it('takes a stop as it is', () => {
    const smoother = new SnapSmoother();
    const {x, now} = driving(smoother, 20);
    expect(smoother.onTarget(new Vector3(x, 0, 0), now + 100)).toBeNull();
  });

  it('takes braking as it is', () => {
    const smoother = new SnapSmoother();
    const {x, now} = driving(smoother, 20);
    expect(smoother.onTarget(new Vector3(x + 1.0, 0, 0), now + 100)).toBeNull();
  });

  it('takes a turn as it is', () => {
    const smoother = new SnapSmoother();
    const {x, now} = driving(smoother, 20);
    // 0.25 rad in one tick at full speed
    expect(smoother.onTarget(new Vector3(x + 1.7 * Math.cos(0.25), 0, 1.7 * Math.sin(0.25)), now + 100)).toBeNull();
  });

  it('glides out of a correction of 1 m sideways at full speed', () => {
    const smoother = new SnapSmoother();
    const {x, now} = driving(smoother, 20);
    expect(smoother.onTarget(new Vector3(x + 1.7, 0, 1), now + 100)).not.toBeNull();
  });

  it('glides out of a correction of 1 m back beyond a stop', () => {
    const smoother = new SnapSmoother();
    const {x, now} = driving(smoother, 20);
    expect(smoother.onTarget(new Vector3(x - 1, 0, 0), now + 100)).not.toBeNull();
  });

  it('glides out of a correction of 5 m during a drive', () => {
    const smoother = new SnapSmoother();
    const {x, now} = driving(smoother, 20);
    // the server puts it 5 m to the side
    const correction = smoother.onTarget(new Vector3(x + 1.7, 0, 5), now + 100)!;
    expect(correction.z).toBeCloseTo(5, 5);
    // the drawn position does not move at this instant: the glide starts 5 m over, the offset takes it back
    expect(smoother.offsetAt(now + 100).z).toBeCloseTo(-5, 5);
    expect(Math.abs(smoother.offsetAt(now + 230).z)).toBeLessThan(5 * 0.4);
    expect(smoother.offsetAt(now + 800).length()).toBe(0);
  });

  it('glides out of a correction of a standing unit when it sets off', () => {
    const smoother = new SnapSmoother();
    let now = 1000;
    smoother.reset(new Vector3(0, 0, 0), now);
    now += 17000; // stood for 17 s, the worker 4 m off the server
    expect(smoother.onTarget(new Vector3(4, 0, 0), now)).not.toBeNull();
  });

  it('adds a second correction to what is left of the first', () => {
    const smoother = new SnapSmoother();
    const {x, now} = driving(smoother, 20);
    smoother.onTarget(new Vector3(x + 1.7, 0, 5), now + 100);
    const left = smoother.offsetAt(now + 200).z;
    smoother.onTarget(new Vector3(x + 3.4, 0, 8), now + 200);
    expect(smoother.offsetAt(now + 200).z).toBeCloseTo(left - 3, 5);
  });

  it('forgets everything on a reset', () => {
    const smoother = new SnapSmoother();
    const {x, now} = driving(smoother, 20);
    smoother.onTarget(new Vector3(x + 1.7, 0, 5), now + 100);
    smoother.reset(new Vector3(500, 0, 500), now + 150);
    expect(smoother.offsetAt(now + 150).length()).toBe(0);
  });
});
