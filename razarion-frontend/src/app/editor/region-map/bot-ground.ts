import {BotConfig, BotGroundSlopeBox, DecimalPosition, PlaceConfig} from '../../generated/razarion-share';
import {isInsidePolygon} from './region-map-model';

/** The ground boxes of a bot and its realm, one made from the other. Pure data. */

/** Edge length of a ground box, as BabylonTerrainTileImpl.BOT_BOX_LENGTH, which would pull in the renderer */
export const GROUND_BOX_LENGTH = 8;

/** The boxes that fill the realm, by their centres */
export function groundFromRealm(realm: PlaceConfig): DecimalPosition[] {
  const positions: DecimalPosition[] = [];
  const fill = (x1: number, y1: number, x2: number, y2: number, inside: (p: DecimalPosition) => boolean) => {
    for (let x = Math.floor(x1 / GROUND_BOX_LENGTH) * GROUND_BOX_LENGTH; x <= x2; x += GROUND_BOX_LENGTH) {
      for (let y = Math.floor(y1 / GROUND_BOX_LENGTH) * GROUND_BOX_LENGTH; y <= y2; y += GROUND_BOX_LENGTH) {
        if (inside({x, y})) {
          positions.push({x, y});
        }
      }
    }
  };
  const corners = realm.polygon2D?.corners;
  if (corners && corners.length >= 3) {
    const xs = corners.map(c => c.x);
    const ys = corners.map(c => c.y);
    fill(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), p => isInsidePolygon(corners, p));
  } else if (realm.position && realm.radius) {
    const {x, y} = realm.position;
    const r = realm.radius;
    fill(x - r, y - r, x + r, y + r, p => (p.x - x) ** 2 + (p.y - y) ** 2 <= r * r);
  }
  return positions;
}

/** The outline of the ground boxes and slopes; of several separate areas the one with the longest outline. Null without boxes. */
export function realmFromGround(bot: BotConfig): PlaceConfig | null {
  const points = [
    ...(bot.groundBoxPositions ?? []),
    ...(bot.botGroundSlopeBoxes ?? []).map(box => ({x: box.xPos, y: box.yPos}))
  ];
  if (points.length < 1) {
    return null;
  }
  const halfBox = GROUND_BOX_LENGTH / 2;

  // Build grid occupancy set from box center positions
  const occupied = new Map<string, { gx: number, gy: number }>();
  for (const p of points) {
    const gx = Math.round(p.x / GROUND_BOX_LENGTH);
    const gy = Math.round(p.y / GROUND_BOX_LENGTH);
    occupied.set(`${gx},${gy}`, {gx, gy});
  }

  // Collect directed boundary edges (counterclockwise winding)
  type Edge = { fromX: number, fromY: number, toX: number, toY: number };
  const edges: Edge[] = [];
  for (const {gx, gy} of occupied.values()) {
    const x = gx * GROUND_BOX_LENGTH;
    const y = gy * GROUND_BOX_LENGTH;
    if (!occupied.has(`${gx},${gy - 1}`)) { // bottom empty
      edges.push({fromX: x - halfBox, fromY: y - halfBox, toX: x + halfBox, toY: y - halfBox});
    }
    if (!occupied.has(`${gx + 1},${gy}`)) { // right empty
      edges.push({fromX: x + halfBox, fromY: y - halfBox, toX: x + halfBox, toY: y + halfBox});
    }
    if (!occupied.has(`${gx},${gy + 1}`)) { // top empty
      edges.push({fromX: x + halfBox, fromY: y + halfBox, toX: x - halfBox, toY: y + halfBox});
    }
    if (!occupied.has(`${gx - 1},${gy}`)) { // left empty
      edges.push({fromX: x - halfBox, fromY: y + halfBox, toX: x - halfBox, toY: y - halfBox});
    }
  }

  // Build adjacency: from vertex key to outgoing edges
  const adjacency = new Map<string, Edge[]>();
  for (const edge of edges) {
    const key = `${edge.fromX},${edge.fromY}`;
    adjacency.set(key, [...(adjacency.get(key) ?? []), edge]);
  }

  // Trace boundary loops, keep the longest (outer boundary)
  const visited = new Set<Edge>();
  let longestLoop: DecimalPosition[] = [];
  for (const edge of edges) {
    const loop: DecimalPosition[] = [];
    let current: Edge | undefined = edge;
    while (current && !visited.has(current)) {
      visited.add(current);
      loop.push({x: current.fromX, y: current.fromY});
      current = adjacency.get(`${current.toX},${current.toY}`)?.find(e => !visited.has(e));
    }
    if (loop.length > longestLoop.length) {
      longestLoop = loop;
    }
  }
  return {polygon2D: {corners: removeCollinearPoints(longestLoop), lines: []}, position: null, radius: null};
}

function removeCollinearPoints(points: DecimalPosition[]): DecimalPosition[] {
  const n = points.length;
  return points.filter((curr, i) => {
    const prev = points[(i - 1 + n) % n];
    const next = points[(i + 1) % n];
    return Math.abs((curr.x - prev.x) * (next.y - prev.y) - (curr.y - prev.y) * (next.x - prev.x)) > 0.001;
  });
}

// ===== Painting =====

/** Tilt of a slope, as BabylonTerrainTileImpl.BOT_BOX_Z_ROTATION */
export const GROUND_SLOPE_DEGREES = 22;
/** Boxes may overlap by less than this: a slope is shifted a little so that its upper edge meets the next box */
const OVERLAP_TOLERANCE = 0.7;

/** Where a slope leads up to, in the order of its turns */
export type SlopeUp = 'east' | 'south' | 'west' | 'north';
export const SLOPE_UPS: SlopeUp[] = ['east', 'south', 'west', 'north'];
export type GroundTool = 'box' | 'slope' | 'erase';

/** The box centre for a point of the map: on the grid of the boxes that are there, or off it on whole metres */
export function snapToGround(bot: BotConfig, p: DecimalPosition, offGrid: boolean): DecimalPosition {
  if (offGrid) {
    return {x: Math.round(p.x), y: Math.round(p.y)};
  }
  const first = bot.groundBoxPositions?.[0] ?? {x: 0, y: 0};
  const snap = (value: number, grid: number) => grid + Math.round((value - grid) / GROUND_BOX_LENGTH) * GROUND_BOX_LENGTH;
  return {x: snap(p.x, first.x), y: snap(p.y, first.y)};
}

/** A slope in the cell around the centre: its upper edge lies on the edge of the cell, at the height of the boxes */
export function slopeAt(center: DecimalPosition, up: SlopeUp, groundHeight: number): BotGroundSlopeBox {
  const half = GROUND_BOX_LENGTH / 2;
  const angle = GROUND_SLOPE_DEGREES * Math.PI / 180;
  const shift = half - half * Math.cos(angle);
  const turns = SLOPE_UPS.indexOf(up);
  return {
    xPos: center.x + [shift, 0, -shift, 0][turns],
    yPos: center.y + [0, -shift, 0, shift][turns],
    height: groundHeight - half * Math.sin(angle),
    yRot: turns * Math.PI / 2,
    zRot: angle
  };
}

export function slopeUp(slope: BotGroundSlopeBox): SlopeUp {
  return SLOPE_UPS[((Math.round(slope.yRot / (Math.PI / 2)) % 4) + 4) % 4];
}

/** Paints one box or slope or erases what is under the point. Returns false if nothing changed. */
export function paintGround(bot: BotConfig, tool: GroundTool, up: SlopeUp, p: DecimalPosition, offGrid: boolean): boolean {
  const boxes = bot.groundBoxPositions ?? [];
  const slopes = bot.botGroundSlopeBoxes ?? [];
  if (tool === 'erase') {
    const inside = (x: number, y: number) => Math.abs(x - p.x) <= GROUND_BOX_LENGTH / 2 && Math.abs(y - p.y) <= GROUND_BOX_LENGTH / 2;
    bot.groundBoxPositions = boxes.filter(b => !inside(b.x, b.y));
    bot.botGroundSlopeBoxes = slopes.filter(s => !inside(s.xPos, s.yPos));
    return bot.groundBoxPositions.length < boxes.length || bot.botGroundSlopeBoxes.length < slopes.length;
  }
  const center = snapToGround(bot, p, offGrid);
  const overlaps = (x: number, y: number, at: DecimalPosition) =>
    Math.abs(x - at.x) < GROUND_BOX_LENGTH - OVERLAP_TOLERANCE && Math.abs(y - at.y) < GROUND_BOX_LENGTH - OVERLAP_TOLERANCE;
  if (tool === 'box') {
    if (boxes.some(b => overlaps(b.x, b.y, center))) {
      return false;
    }
    bot.groundBoxPositions = [...boxes, center];
  } else {
    const slope = slopeAt(center, up, bot.groundBoxHeight ?? 0);
    if (slopes.some(s => overlaps(s.xPos, s.yPos, {x: slope.xPos, y: slope.yPos}))) {
      return false;
    }
    bot.botGroundSlopeBoxes = [...slopes, slope];
  }
  return true;
}
