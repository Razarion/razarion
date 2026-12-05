import {computeTileMesh, isInland, separateInland} from './tile-ground-compute';

describe('inland ground', () => {
  const SIZE = 8, NODES = SIZE + 1;
  const flat = (height: number) => new Float64Array(NODES * NODES).fill(height);
  const shore = (distance: number) => new Float32Array(NODES * NODES * 2).fill(distance);

  it('is flat land away from the water', () => {
    expect(isInland(flat(0.5), shore(15), SIZE, 3, 3)).toBeTrue();
  });

  it('is neither low ground nor the beach strip', () => {
    expect(isInland(flat(0.3), shore(15), SIZE, 3, 3)).toBeFalse();
    expect(isInland(flat(0.5), shore(4), SIZE, 3, 3)).toBeFalse();
  });

  it('keeps a cell away from rock, across the tile edge too', () => {
    const heights = flat(0.5);
    heights[0] = 3; // only cell (0, 0) is a cliff
    expect(isInland(heights, shore(15), SIZE, 1, 1)).toBeFalse();
    expect(isInland(heights, shore(15), SIZE, SIZE - 1, 0)).toBeFalse();
    expect(isInland(heights, shore(15), SIZE, 2, 2)).toBeTrue();
  });

  it('gets a run of triangles of its own between the ground and the asphalt', () => {
    const heights = flat(0.5);
    heights[0] = 3;
    const mesh = computeTileMesh(heights, SIZE, 0, 0, [4, 4, 6, 6]);
    const before = Array.from(mesh.indices);
    separateInland(mesh, heights, shore(15), SIZE);
    // The cliff and its 8 neighbours, 4 asphalt cells, the rest is inland
    expect([mesh.groundIndexCount, mesh.inlandIndexCount, mesh.asphaltIndexCount].map(count => count / 6)).toEqual([9, 51, 4]);
    expect(Array.from(mesh.indices).sort((a, b) => a - b)).toEqual(before.sort((a, b) => a - b));
    const asphaltStart = mesh.groundIndexCount + mesh.inlandIndexCount;
    expect(mesh.indices[asphaltStart]).toBe(4 + 4 * NODES);
  });
});
