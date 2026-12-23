import {pointInPolygon, TipRegion} from './tip-region';

describe('pointInPolygon', () => {
  // The harbour zone of the Noob Island band: a long rectangle along the coast.
  const BAND = [{x: 0, y: 140}, {x: 1245, y: 140}, {x: 1245, y: 225}, {x: 0, y: 225}];

  // Phase 2 region 1: 850 m deep, the builder lands on its northern edge.
  const DEEP = [{x: 0, y: 300}, {x: 1260, y: 300}, {x: 1260, y: 1150}, {x: 0, y: 1150}];

  it('takes the point of a long band straight across from the builder', () => {
    expect(pointInPolygon(BAND, {x: 400, y: 120})).toEqual({x: 400, y: 170});
  });

  it('keeps a margin from the ends of the band', () => {
    expect(pointInPolygon(BAND, {x: -50, y: 120})).toEqual({x: 20, y: 170});
    expect(pointInPolygon(BAND, {x: 2000, y: 120})).toEqual({x: 1225, y: 170});
  });

  it('takes the point of a deep region just behind where the builder landed, not on its middle line', () => {
    expect(pointInPolygon(DEEP, {x: 300, y: 290})).toEqual({x: 300, y: 330});
  });

  it('takes the builder\'s own place when it already stands well inside', () => {
    expect(pointInPolygon(DEEP, {x: 300, y: 450})).toEqual({x: 300, y: 450});
  });

  it('takes the middle of the widest part without a builder', () => {
    expect(pointInPolygon(BAND, null)).toEqual({x: 622.5, y: 182.5, width: 1245} as any);
  });

  it('takes the middle of a narrow strip along a wavy coast', () => {
    // 13 m of water off a coast that waves by 10 m, corners every 15 m: like quest 386 on the band.
    const coast = (x: number) => 160 + 10 * Math.sin(x / 40);
    const strip: { x: number, y: number }[] = [];
    for (let x = 0; x <= 600; x += 15) strip.push({x, y: coast(x) + 1});
    for (let x = 600; x >= 0; x -= 15) strip.push({x, y: coast(x) + 14});
    const point = pointInPolygon(strip, {x: 300, y: 120})!;
    expect(point.y - coast(point.x)).toBeGreaterThan(4);
    expect(point.y - coast(point.x)).toBeLessThan(11);
    expect(Math.abs(point.x - 300)).toBeLessThan(60);
  });

  it('stays inside a bent region', () => {
    // An L: the lower bar is wide, the upright narrow. From above the upright the point lands in it.
    const L = [{x: 0, y: 0}, {x: 100, y: 0}, {x: 100, y: 10}, {x: 10, y: 10}, {x: 10, y: 100}, {x: 0, y: 100}];
    const point = pointInPolygon(L, {x: 5, y: 200})!;
    expect(point.x).toBe(5);
    expect(point.y).toBe(70);
  });
});

describe('TipRegion.approachFrom with a landing check', () => {
  // An island 400 x 200: a beach along its south side (y 1000-1040), a cliff everywhere else.
  const ISLAND = [{x: 0, y: 1000}, {x: 400, y: 1000}, {x: 400, y: 1200}, {x: 0, y: 1200}];
  const region = new TipRegion({
    getPosition: () => null,
    toRadiusAngular: () => 0,
    getPolygon2D: () => ({toCornersAngular: () => ISLAND.map(c => ({getX: () => c.x, getY: () => c.y}))})
  } as any);
  const beach = (point: { x: number, y: number }) => point.y < 1040 && point.x > 0 && point.x < 400;

  it('sends a ship south of the island to the water off the beach, as before', () => {
    expect(region.approachFrom({x: 200, y: 900}, 12, beach)).toEqual({x: 200, y: 988});
  });

  it('sends a ship behind the island round to the beach, not to the cliff in front of it', () => {
    const water = region.approachFrom({x: 200, y: 1300}, 12, beach)!;
    expect(water.y).toBeLessThan(1000);
    expect(water.x).toBeGreaterThan(0);
    expect(water.x).toBeLessThan(400);
  });

  it('keeps a ship that already lies off the beach where it is', () => {
    expect(region.approachFrom({x: 100, y: 992}, 12, beach)).toEqual({x: 100, y: 992});
  });

  it('does not keep a ship that lies off the cliff', () => {
    // Off the east cliff: along the coast to where the beach begins, at the island's south-east corner.
    expect(region.approachFrom({x: 410, y: 1100}, 12, beach)!.y).toBeLessThan(1040);
  });

  it('takes the nearest edge when no coast has land behind it', () => {
    expect(region.approachFrom({x: 200, y: 1300}, 12, () => false)).toEqual({x: 200, y: 1212});
  });
});

describe('TipRegion.pointAwayFrom', () => {
  // Quest 486: the water along the Phase 2 coast, a long band.
  const COAST = [{x: 0, y: 270}, {x: 1260, y: 270}, {x: 1260, y: 300}, {x: 0, y: 300}];
  const region = new TipRegion({
    getPosition: () => null,
    toRadiusAngular: () => 0,
    getPolygon2D: () => ({toCornersAngular: () => COAST.map(c => ({getX: () => c.x, getY: () => c.y}))})
  } as any);
  // Another player's base inland at (127, 350); crowded within 90 m of it.
  const crowded = (point: { x: number, y: number }) => Math.hypot(point.x - 127, point.y - 350) < 90;

  it('keeps the point straight across from the ship when no base is near', () => {
    expect(region.pointAwayFrom({x: 600, y: 200}, crowded)).toEqual(region.pointFor({x: 600, y: 200}));
  });

  it('slides along the coast away from another player\'s base', () => {
    const point = region.pointAwayFrom({x: 119, y: 200}, crowded)!;
    expect(crowded(point)).toBeFalse();
    // The nearest free piece of coast, not one far away.
    expect(Math.abs(point.x - 119)).toBeLessThanOrEqual(100);
    expect(point.y).toBeGreaterThanOrEqual(270);
    expect(point.y).toBeLessThanOrEqual(300);
  });

  it('falls back to the plain point when the whole coast is taken', () => {
    expect(region.pointAwayFrom({x: 119, y: 200}, () => true)).toEqual(region.pointFor({x: 119, y: 200}));
  });
});
