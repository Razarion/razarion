interface Point {
  x: number;
  y: number;
}

/** Units this close together count as one group. */
const GROUP_RADIUS = 60;
/** A phone held upright shows under 40 m across: what stands within this of a unit is in the picture with it. */
const PICTURE_RADIUS = 20;

/**
 * The biggest group among the units: those around the unit with the most others within GROUP_RADIUS.
 * Between groups of the same size the one nearest to `near` (where the camera is), then the lowest id.
 */
export function biggestGroup<T extends Point & { id: number }>(units: T[], near: Point | null): T[] {
  const anchor = mostNeighbours(units, GROUP_RADIUS, near);
  return anchor ? units.filter(unit => distance(unit, anchor) <= GROUP_RADIUS) : [];
}

/**
 * Where the camera jumps to show these units: always onto one of them, the one in the thick of the
 * biggest group. Any middle of units that stand apart can be empty ground - on a phone already with
 * two groups 60 m from each other (Hawk-36, 2026-12-13).
 */
export function focusUnit<T extends Point & { id: number }>(units: T[], near: Point | null): T | null {
  const group = biggestGroup(units, near);
  if (group.length === 0) {
    return null;
  }
  const middle = {
    x: group.reduce((sum, unit) => sum + unit.x, 0) / group.length,
    y: group.reduce((sum, unit) => sum + unit.y, 0) / group.length
  };
  return mostNeighbours(group, PICTURE_RADIUS, middle);
}

function mostNeighbours<T extends Point & { id: number }>(units: T[], radius: number, near: Point | null): T | null {
  const ranked = units.map(unit => ({
    unit,
    neighbours: units.filter(other => distance(unit, other) <= radius).length,
    away: near ? distance(unit, near) : 0
  }));
  ranked.sort((a, b) => b.neighbours - a.neighbours || a.away - b.away || a.unit.id - b.unit.id);
  return ranked[0]?.unit ?? null;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
