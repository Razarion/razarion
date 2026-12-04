import {MAX_WHEEL_STEP, wheelStep} from "./wheel-roller";

describe('wheelStep', () => {
  it('rolls the distance driven while slow', () => {
    expect(wheelStep(0.03, 0.3)).toBeCloseTo(0.1);
    expect(wheelStep(-0.03, 0.3)).toBeCloseTo(-0.1);
  });

  it('never turns so far in a frame that the spokes seem to run backwards', () => {
    expect(wheelStep(1, 0.3)).toBe(MAX_WHEEL_STEP);
    expect(wheelStep(-1, 0.3)).toBe(-MAX_WHEEL_STEP);
  });
});
