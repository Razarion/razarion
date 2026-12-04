import {transferPose} from './container-transfer';

describe('transferPose', () => {
  it('stands full size on the ground at one end and is small in the hold at the other', () => {
    const ground = transferPose(0, 15);
    expect(ground.across).toBe(0);
    expect(ground.lift).toBeCloseTo(0);
    expect(ground.scale).toBe(1);

    const hold = transferPose(1, 15);
    expect(hold.across).toBe(1);
    expect(hold.lift).toBeCloseTo(0);
    expect(hold.scale).toBeCloseTo(0.2);
  });

  it('is lifted over the water on the way', () => {
    expect(transferPose(0.5, 15).lift).toBeGreaterThan(2);
  });
});
