import {pullTowardCenter} from './out-of-view-jump';

/** The "go there" chip backs away from the HUD along the trail. */
describe('pullTowardCenter', () => {
  const center = {x: 500, y: 400};
  const start = {x: 900, y: 100};

  it('keeps the start when it is free', () => {
    expect(pullTowardCenter(start, center, () => true)).toEqual(start);
  });

  it('backs toward the centre until free, staying on the line', () => {
    // A HUD panel over the right quarter of the picture.
    const place = pullTowardCenter(start, center, point => point.x < 750);
    expect(place.x).toBeLessThan(750);
    expect(place.x).toBeGreaterThan(center.x);
    // On the line from the centre to the start.
    expect((place.y - center.y) / (place.x - center.x)).toBeCloseTo((start.y - center.y) / (start.x - center.x));
  });

  it('never goes all the way to the centre and falls back to the start when nothing is free', () => {
    const tried: { x: number, y: number }[] = [];
    const place = pullTowardCenter(start, center, point => {
      tried.push(point);
      return false;
    });
    expect(place).toEqual(start);
    const innermost = tried[tried.length - 1];
    expect(innermost.x - center.x).toBeCloseTo((start.x - center.x) * 0.25);
  });
});
