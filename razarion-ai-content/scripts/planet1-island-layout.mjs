// Layout of planet 1 as one round island (2026-12-29, draft): six equal sectors around the middle of a 1280 x 1280 m
// planet. A sector's shore is 377 m long (a cell of the noob band, noob-band-layout.mjs, had 315 m), and the distances
// from the shore are the band's, so L1-L5 play as before. The camps of L7-L9 stand in the middle, and the water quests
// (dockyard, hydra, transporter) come last: every sector has a water bot and a small target island of its own, because
// a single one would be more than 1 km of sailing from the far side.
//
// Shared by planet1-island.mjs (height map, terrain objects, minimap, SQL). Game coordinates, origin bottom-left,
// y up, 1 node = 1 m. Angles in degrees, 0 = east, 90 = north.

export const SIZE = 1280;                                // tiles of 160 m
export const CENTER = SIZE / 2;
export const R = 360;                                    // mean shore radius
// Fill order of the sectors: north first, there the water is at the top of the picture as in the noob band
export const SECTORS = [90, 30, 150, 330, 210, 270];
export const at = (r, deg) => ({ x: CENTER + r * Math.cos(deg * Math.PI / 180), y: CENTER + r * Math.sin(deg * Math.PI / 180) });
export const polar = (x, y) => ({ r: Math.hypot(x - CENTER, y - CENTER), deg: (Math.atan2(y - CENTER, x - CENTER) * 180 / Math.PI + 360) % 360 });
/** Shore radius: gentle bays, so it does not read as a circle drawn with compasses. */
export const shoreR = (deg) => { const a = deg * Math.PI / 180; return R + 5 * Math.sin(5 * a + 1) + 3 * Math.sin(11 * a) + 1.5 * Math.sin(23 * a + 2); };

export const SPAWN_R = R - 40;                           // 40 m from the shore
const SPAWN_STEP = 21, SPAWN_GAP = 25;                   // m along the ring: between spots, and from the sector's axis
/** Two groups of five per sector, the gap between them on the axis (StartPositionFinderService.CELL_GAP splits them). */
export const spawns = SECTORS.flatMap((axis) => [-1, 1].flatMap((side) =>
  [0, 1, 2, 3, 4].map((k) => at(SPAWN_R, axis + side * (SPAWN_GAP + SPAWN_STEP * k) / SPAWN_R * 180 / Math.PI))));

export const FIELD = [R - 85, R - 62];                   // Razarion, per sector
export const EXTRACTOR_RING = [R - 120, R - 105];
export const TESLA_R = R - 150;
export const CAMP_R = R - 180;                           // Spire and Uplink camps and boxes inside
export const HALF_SECTOR = 26;                           // degrees either side of the axis that belong to play; groves beyond

export const waterBot = (axis) => at(R + 62, axis - 15);
/**
 * The water bot's platform, a U that opens towards the shore: the player's Hydra sails straight in. In the noob band it
 * opened to the sea to keep the transporters out, here the target islands lie 30 degrees to either side of every bot.
 * u along the shore, v towards it, 0 = waterBot(axis). Hydras in front (quest 388), dockyard and builder behind them.
 * Nothing reaches the dockyard zone, which begins at v = 37 at the closest bot: ranges are 15 m, the Marlins' 17 m,
 * plus the radii of both units.
 */
export const WATER_BOT = {
  plates: [...[-16, -8].flatMap((v) => [-24, -16, -8, 0, 8, 16, 24].map((u) => [u, v])), ...[0, 8].flatMap((v) => [-24, -16, 16, 24].map((u) => [u, v]))], // middles, 8 x 8 m
  realm: [-20, 20, -12, 22],                             // u from, to, v from, to
  items: {                                               // by item type: positions, or areas like the realm
    13: [[0, -8]], 9: [[0, 0]],                          // Builder, Dockyard
    10: [[-7.5, 10], [7.5, 10], [0, 7]],                 // Hydras
    29: [[-8, 3], [8, 3], [0, 12.5]],                    // Marlins and Badgers, when it rages
    20: [[-18.8, -13.2, -10.8, 10.8], [-10.8, 10.8, -10.8, -5.2], [13.2, 18.8, -10.8, 10.8]],
  },
};
/** (u, v) of a sector's water bot to game coordinates. In quarter turns, the plates are axis-aligned squares. */
export const waterBotFrame = (axis) => {
  const c = waterBot(axis), turn = Math.round((axis - 15 - 90) / 90) * Math.PI / 2, cos = Math.round(Math.cos(turn)), sin = Math.round(Math.sin(turn));
  return ([u, v]) => ({ x: +(c.x + u * cos + v * sin).toFixed(2), y: +(c.y + u * sin - v * cos).toFixed(2) });
};
export const targetIsland = (axis) => at(R + 150, axis + 15);           // some 115 m of water, as the crossing of the noob band
export const TARGET_ISLAND_R = 33;

const round = (p) => ({ x: +p.x.toFixed(1), y: +p.y.toFixed(1) });
/** A piece of a ring as a polygon. */
export function arc(r0, r1, deg0, deg1, step = 3) {
  const outer = [], inner = [], n = Math.ceil((deg1 - deg0) / step);
  for (let i = 0; i <= n; i++) {
    const deg = deg0 + (deg1 - deg0) * i / n;
    outer.push(round(at(r1, deg))); inner.unshift(round(at(r0, deg)));
  }
  return [...outer, ...inner];
}
/**
 * One polygon over a piece at every target island: a quest place holds one polygon only, so the pieces hang together by
 * a hairline of water. near and far give the two sides of a piece, both counter-clockwise around the planet.
 */
const chain = (near, far) => {
  const axes = [...SECTORS].sort((a, b) => a - b), side = (f) => axes.map((axis) => f(targetIsland(axis), axis + 15));
  return [...side(near).flat(), ...side(far).reverse().map((s) => s.reverse()).flat()].map(round);
};
/** Half a circle around c, from its clockwise tip to its counter-clockwise one, on the planet's side or away from it. */
const half = (c, deg, radius, towardsPlanet, reach = 90, n = 16) => Array.from({ length: n + 1 }, (_, i) => {
  const a = (deg + (towardsPlanet ? 180 + reach - 2 * reach * i / n : -reach + 2 * reach * i / n)) * Math.PI / 180;
  return { x: c.x + radius * Math.cos(a), y: c.y + radius * Math.sin(a) };
});
/** Unload anywhere on a target island. The sides are a hair apart at the tips, or the polygon would touch itself. */
export const targetLand = () => chain((c, deg) => half(c, deg, TARGET_ISLAND_R, true, 89.8), (c, deg) => half(c, deg, TARGET_ISLAND_R, false, 89.8));
/** Sail to the water 2 to 14 m off a target island, on the planet's side: a ship unloads up to 20 m far. */
export const landingZone = () => {
  // The hairline to the next island leaves the outer side at right angles, 60 degrees round from the planet's side
  const side = (c, deg, radius, from, to, n) => Array.from({ length: n + 1 }, (_, i) => {
    const a = (deg + 180 + from + (to - from) * i / n) * Math.PI / 180;
    return { x: c.x + radius * Math.cos(a), y: c.y + radius * Math.sin(a) };
  });
  const outer = TARGET_ISLAND_R + 16, inner = TARGET_ISLAND_R + 4;
  return chain((c, deg) => side(c, deg, outer, 59.8, -59.8, 12),
    (c, deg) => [...side(c, deg, outer, 60.2, 80, 2), ...side(c, deg, inner, 80, -80, 14), ...side(c, deg, outer, -80, -60.2, 2)]);
};
/** Where the dockyard goes: the water 1 to 14 m off the shore, all around but for a slit. */
export const dockyardZone = (step = 2) => {
  const outer = [], inner = [];
  for (let deg = 0.5; deg <= 359.5; deg += step) { outer.push(round(at(shoreR(deg) + 14, deg))); inner.unshift(round(at(shoreR(deg) + 1, deg))); }
  return [...outer, ...inner];
};
export const disc = (r, corners = 60) => Array.from({ length: corners }, (_, i) => round(at(r, i * 360 / corners)));
