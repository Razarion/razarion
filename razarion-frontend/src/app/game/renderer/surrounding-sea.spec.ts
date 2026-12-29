import {SEA_REACH, seaAroundPlanet} from './surrounding-sea';

describe('seaAroundPlanet', () => {
  const strips = seaAroundPlanet(1280, 960);
  const covering = (x: number, z: number) => strips.filter(({positions: p}) =>
    x > p[0] && x < p[6] && z > p[2] && z < p[8]).length;

  it('leaves the planet out and covers everything around it once', () => {
    expect(covering(640, 480)).toBe(0);
    expect(covering(1, 1)).toBe(0);
    for (const [x, z] of [[-1, 480], [1281, 480], [640, -1], [640, 961], [-1, -1], [1281, 961], [-1, 961], [1281, -1],
      [640, 960 + SEA_REACH - 1]]) {
      expect(covering(x, z)).withContext(x + '/' + z).toBe(1);
    }
  });

  it('winds its triangles as the terrain does and goes on with its texture', () => {
    for (const {positions: p, uvs, indices} of strips) {
      const [a, b, c] = indices.slice(0, 3).map(i => [p[i * 3], p[i * 3 + 2]]);
      // The terrain's (bottom left, bottom right, top left) turns the same way
      expect((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).toBeGreaterThan(0);
      expect(uvs[0] * 160).toBeCloseTo(p[0]);
      expect(uvs[1] * 160).toBeCloseTo(p[2]);
    }
  });
});
