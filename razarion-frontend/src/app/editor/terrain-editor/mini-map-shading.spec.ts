import {miniMapHeights, miniMapRampRgb, miniMapRgb, shadeMiniMap} from './mini-map-shading';

describe('mini-map-shading', () => {
  it('colours deep water blue, low land green and peaks light', () => {
    const water = miniMapRampRgb(-8);
    expect(water[2]).toBeGreaterThan(water[0]);
    const land = miniMapRampRgb(2);
    expect(land[1]).toBeGreaterThan(land[0]);
    expect(land[1]).toBeGreaterThan(land[2]);
    const peak = miniMapRampRgb(120);
    expect(Math.min(...peak)).toBeGreaterThan(200);
  });

  it('interpolates between the ramp stops', () => {
    const a = miniMapRampRgb(4), b = miniMapRampRgb(10), mid = miniMapRampRgb(7);
    expect(mid[1]).toBeLessThan(a[1]);
    expect(mid[1]).toBeGreaterThan(b[1]);
  });

  it('lights a slope facing north-west and darkens one facing south-east', () => {
    const flat = miniMapRgb(5, 0, 0);
    // Height falls towards the west and north: the slope faces north-west.
    const lit = miniMapRgb(5, 0.5, -0.5);
    const dark = miniMapRgb(5, -0.5, 0.5);
    expect(lit[1]).toBeGreaterThan(flat[1]);
    expect(dark[1]).toBeLessThan(flat[1]);
  });

  it('fills every pixel opaque, reading row 0 as north', () => {
    const w = 3, h = 3;
    // A ridge rising towards the south (bottom rows higher): its face looks north, towards the light.
    const heights = new Float32Array([0.5, 0.5, 0.5, 5, 5, 5, 10, 10, 10]);
    const rgba = new Uint8ClampedArray(w * h * 4);
    shadeMiniMap(heights, w, h, 5, rgba);
    for (let i = 3; i < rgba.length; i += 4) {
      expect(rgba[i]).toBe(255);
    }
    const middle = (1 * w + 1) * 4;
    const flat = miniMapRgb(5, 0, 0);
    expect(rgba[middle + 1]).toBeGreaterThan(flat[1]);
  });
});

describe('miniMapHeights', () => {
  it('takes the mean of the nodes under a pixel, north at the top', () => {
    const heights = miniMapHeights((x, y) => x + 10 * y, 4, 4, 2, 2);
    expect([...heights]).toEqual([25.5, 27.5, 5.5, 7.5]);
  });

  it('runs smoothly between the nodes if there are fewer of them than pixels', () => {
    const heights = miniMapHeights((x, y) => x + 10 * y, 2, 2, 4, 4);
    expect([...heights.slice(0, 4)]).toEqual([10.25, 10.75, 11, 11]);
    expect([...heights.slice(12)]).toEqual([2.75, 3.25, 3.5, 3.5]);
  });
});
