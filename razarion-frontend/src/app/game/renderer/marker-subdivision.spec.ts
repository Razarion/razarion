import {MarkerPoint2D, subdivideTriangle} from './marker-subdivision';

describe('subdivideTriangle', () => {
  const area = ([a, b, c]: MarkerPoint2D[]) => ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
  const longestEdge = (t: MarkerPoint2D[]) => Math.max(...t.map((p, i) => Math.hypot(p.x - t[(i + 1) % 3].x, p.y - t[(i + 1) % 3].y)));

  it('covers the triangle with pieces of short edges, all turned the same way', () => {
    const triangle = [{x: 0, y: 0}, {x: 20, y: 0}, {x: 3, y: 13}];
    const pieces: MarkerPoint2D[][] = [];
    subdivideTriangle(triangle[0], triangle[1], triangle[2], pieces);
    expect(Math.max(...pieces.map(longestEdge))).toBeLessThanOrEqual(2);
    expect(Math.min(...pieces.map(area))).toBeGreaterThan(0);
    expect(pieces.reduce((sum, piece) => sum + area(piece), 0)).toBeCloseTo(area(triangle));
  });

  it('cuts a narrow triangle along its length only', () => {
    const pieces: MarkerPoint2D[][] = [];
    subdivideTriangle({x: 0, y: 0}, {x: 20, y: 0}, {x: 20, y: 1}, pieces);
    expect(pieces.length).toBeLessThan(100);   // 4^4 = 256 when cut into four
  });

  it('leaves level ground in larger pieces, and follows a slope', () => {
    const count = (height: (x: number, y: number) => number) => {
      const pieces: MarkerPoint2D[][] = [];
      subdivideTriangle({x: 0, y: 0}, {x: 20, y: 0}, {x: 3, y: 13}, pieces, height);
      return pieces.length;
    };
    expect(count(() => 0)).toBeLessThan(count((x) => x) / 4);
  });

  it('stops at 1024 pieces of a huge triangle', () => {
    const pieces: MarkerPoint2D[][] = [];
    subdivideTriangle({x: 0, y: 0}, {x: 900, y: 0}, {x: 0, y: 900}, pieces);
    expect(pieces.length).toBe(1024);
  });
});
