import {layoutTrail, TRAIL_CHEVRONS, TRAIL_VIEW_SHARE} from './ground-direction-trail';

/** The chevrons that lead toward a target out of view, on the ground. */
describe('layoutTrail', () => {
  // A 100 x 60 view field around (50, 30), a trapezoid as the perspective makes it.
  const corners = [{x: 10, y: 0}, {x: 90, y: 0}, {x: 100, y: 60}, {x: 0, y: 60}];
  const center = {x: 50, y: 30};

  it('leads from near the centre toward the target and stays inside the view field', () => {
    const layout = layoutTrail(center, {x: 500, y: 30}, corners)!;
    expect(layout.points.length).toBe(TRAIL_CHEVRONS);
    expect(layout.direction.x).toBeCloseTo(1);
    expect(layout.direction.y).toBeCloseTo(0);
    // The ray leaves the trapezoid at x ≈ 95: the trail ends at its share of that.
    const last = layout.points[layout.points.length - 1];
    expect(last.x).toBeCloseTo(50 + 45 * TRAIL_VIEW_SHARE, 1);
    expect(layout.points[0].x).toBeGreaterThan(50);
    for (let i = 1; i < layout.points.length; i++) {
      expect(layout.points[i].x).toBeGreaterThan(layout.points[i - 1].x);
    }
    expect(layout.end.x).toBeGreaterThan(last.x);
  });

  it('ends at the target when the target is nearer than the edge', () => {
    const layout = layoutTrail(center, {x: 50, y: 50}, corners)!;
    const last = layout.points[layout.points.length - 1];
    expect(last.y).toBeCloseTo(50);
    expect(last.x).toBeCloseTo(50);
  });

  it('has nothing to draw for a target on the view centre', () => {
    expect(layoutTrail(center, {x: 50, y: 30}, corners)).toBeNull();
    expect(layoutTrail(center, {x: 51, y: 30}, corners)).toBeNull();
  });

  it('keeps neighbouring chevrons apart', () => {
    const layout = layoutTrail(center, {x: -300, y: -200}, corners)!;
    const a = layout.points[0];
    const b = layout.points[1];
    expect(layout.size).toBeLessThan(Math.hypot(b.x - a.x, b.y - a.y));
  });
});
