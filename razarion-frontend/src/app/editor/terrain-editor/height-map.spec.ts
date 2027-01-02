import {HeightMap} from './height-map';
import {applyHeightBrush, defaultHeightBrushes} from './height-brushes';
import {TerrainKind} from '../../game/renderer/tile-ground-compute';

const flat = (size = 320, height = 20050) => new HeightMap(new Uint16Array(size * size).fill(height), size, size);
const dab = (x: number, y: number) => ({x, y, lower: false, startHeight: 0.5});

describe('height-map', () => {
  it('reads the heights tile by tile, as the server stores them', () => {
    const heights = new Uint16Array(320 * 320).fill(20000);
    // Node 165/3 is in the second tile, node 2/161 in the third
    heights[25600 + 3 * 160 + 5] = 20100;
    heights[2 * 25600 + 160 + 2] = 19900;
    const map = new HeightMap(heights, 320, 320);
    expect(map.nodeHeight(165, 3)).toBeCloseTo(1, 5);
    expect(map.nodeHeight(2, 161)).toBeCloseTo(-1, 5);
    expect(map.heightAt(164.5, 3)).toBeCloseTo(0.5, 5);
    expect(map.heightAt(-1, 3)).toBeNull();
    expect(map.kindAt(164, 3)).toBe(TerrainKind.BLOCKED);
    expect(map.kindAt(1, 160)).toBe(TerrainKind.WATER);
  });

  it('fills up a map that is too short', () => {
    expect(new HeightMap(new Uint16Array(0), 100, 200).nodeHeight(150, 300)).toBeCloseTo(0.5, 5);
  });

  it('takes back a stroke across four tiles and knows what is unsaved', () => {
    const map = flat();
    map.beginStep();
    const tiles = applyHeightBrush(map, 'raise', defaultHeightBrushes(), dab(160, 160));
    applyHeightBrush(map, 'raise', defaultHeightBrushes(), dab(160, 160));
    const patch = map.endStep()!;
    expect([...tiles].sort()).toEqual([0, 1, 2, 3]);
    expect(map.nodeHeight(160, 160)).toBeCloseTo(1.5, 5);
    expect(map.nodeHeight(160, 180)).toBeCloseTo(0.5, 5);
    expect(map.changedTiles().sort()).toEqual([0, 1, 2, 3]);
    map.undo(patch);
    expect(map.nodeHeight(160, 160)).toBeCloseTo(0.5, 5);
    expect(map.changedTiles()).toEqual([]);
  });

  it('merges with what somebody else saved, unless it is the same place', () => {
    const map = flat();
    applyHeightBrush(map, 'raise', defaultHeightBrushes(), dab(50, 50));
    const fresh = new Uint16Array(320 * 320).fill(20050);
    fresh[100 * 160 + 100] = 21000;
    const merged = map.mergeInto(fresh)!;
    expect(merged[100 * 160 + 100]).toBe(21000);
    expect(merged[50 * 160 + 50]).toBe(20100);
    fresh[50 * 160 + 50] = 21000;
    expect(map.mergeInto(fresh)).toBeNull();
    fresh[50 * 160 + 50] = 20100;
    expect(map.mergeInto(fresh)).not.toBeNull();
  });
});

describe('height-brushes', () => {
  it('leaves the edge of the planet whole', () => {
    const map = flat();
    applyHeightBrush(map, 'raise', defaultHeightBrushes(), dab(0, 319));
    expect(map.nodeHeight(0, 319)).toBeCloseTo(1, 5);
    expect(map.nodeHeight(319, 0)).toBeCloseTo(0.5, 5);
  });

  it('levels to the height where the stroke began or to the given one', () => {
    const map = flat();
    const brushes = defaultHeightBrushes();
    applyHeightBrush(map, 'level', brushes, {...dab(50, 50), startHeight: 3});
    expect(map.nodeHeight(50, 50)).toBeCloseTo(3, 5);
    brushes.level.height = -2;
    applyHeightBrush(map, 'level', brushes, {...dab(50, 50), startHeight: 3});
    expect(map.nodeHeight(50, 50)).toBeCloseTo(-2, 5);
  });

  it('smooths a step and leaves a plane alone', () => {
    const map = flat();
    expect(applyHeightBrush(map, 'smooth', defaultHeightBrushes(), dab(50, 50)).size).toBe(0);
    applyHeightBrush(map, 'raise', {...defaultHeightBrushes(), raise: {size: 40, strength: 5, falloff: 0}}, dab(50, 50));
    expect(map.kindAt(69, 50)).toBe(TerrainKind.BLOCKED);
    for (let i = 0; i < 30; i++) {
      applyHeightBrush(map, 'smooth', {...defaultHeightBrushes(), smooth: {size: 60, strength: 1, kernel: 8}}, dab(70, 50));
    }
    expect(map.kindAt(69, 50)).toBe(TerrainKind.LAND);
  });

  it('sets a mountain on the ground without a seam', () => {
    const map = flat();
    applyHeightBrush(map, 'mountain', defaultHeightBrushes(), dab(160, 160));
    let top = 0;
    for (let x = 90; x < 230; x++) {
      for (let y = 90; y < 230; y++) {
        top = Math.max(top, map.nodeHeight(x, y));
      }
    }
    expect(top).toBeGreaterThan(30);
    expect(top).toBeLessThanOrEqual(35);
    expect(map.nodeHeight(91, 160)).toBeCloseTo(0.5, 5);
  });

  it('makes a beach at the waterline', () => {
    const heights = new Uint16Array(320 * 320).fill(20500);
    for (let y = 0; y < 160; y++) {
      heights.fill(19000, y * 160, y * 160 + 50);
    }
    const map = new HeightMap(heights, 320, 320);
    const brushes = defaultHeightBrushes();
    brushes.coast.strength = 1;
    for (let i = 0; i < 3; i++) {
      applyHeightBrush(map, 'coast', brushes, dab(50, 50));
    }
    expect(map.nodeHeight(54, 50)).toBeLessThan(0.3);
    expect(map.nodeHeight(45, 50)).toBeGreaterThan(-1);
    expect(applyHeightBrush(map, 'coast', brushes, dab(250, 250)).size).toBe(0);
  });

  it('makes cliffs in the water passable, and leaves cliffs on land alone', () => {
    const cliff = (low: number) => {
      const map = flat(320, 20050);
      map.write({x0: 0, y0: 0, width: 160, height: 320, data: new Float32Array(160 * 320).fill(low)});
      return map;
    };
    const blocked = (map: HeightMap) => [157, 158, 159, 160, 161].filter(x => map.kindAt(x, 160) === TerrainKind.BLOCKED).length;
    const shore = cliff(-0.5);
    const brushes = defaultHeightBrushes();
    brushes.boundary = {size: 60, strength: 1, iterations: 10};
    expect(blocked(shore)).toBe(1);
    applyHeightBrush(shore, 'boundary', brushes, dab(160, 160));
    expect(blocked(shore)).toBe(0);
    const inland = cliff(5);
    expect(applyHeightBrush(inland, 'boundary', brushes, dab(160, 160)).size).toBe(0);
  });

  it('puts the waterline on the nodes, as one step for undo', () => {
    const map = flat(320, 20050);
    map.write({x0: 0, y0: 0, width: 100, height: 320, data: new Float32Array(100 * 320).fill(-1)});
    map.beginStep();
    expect([...map.fixWaterLevel()].sort()).toEqual([0, 2]);
    const patch = map.endStep()!;
    expect([98, 99, 100].map(x => Math.round(map.nodeHeight(x, 50) * 100))).toEqual([-100, 0, 50]);
    // The editor in the game set the last row of the planet to -200 m
    expect(map.nodeHeight(300, 319)).toBeCloseTo(0.5, 5);
    map.beginStep();
    expect(map.fixWaterLevel().size).withContext('a second time').toBe(0);
    map.endStep();
    map.undo(patch);
    expect(map.nodeHeight(99, 50)).toBeCloseTo(-1, 5);
  });

  it('takes all heights from a file of the same size', () => {
    const map = flat();
    const file = map.toUint16Array();
    expect(map.hasSize(new Uint16Array(25600))).toBeFalse();
    file[25600] = 21000;
    map.beginStep();
    expect([...map.replaceAll(file)]).toEqual([1]);
    expect(map.nodeHeight(160, 0)).toBeCloseTo(10, 5);
    map.undo(map.endStep()!);
    expect(map.changedTiles()).toEqual([]);
  });
});
