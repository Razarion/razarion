// The lake of L14/L15 nearer to the player, its island with a cliff at the back (2026-12-22).
//
// Before: the lake's south shore at y ~1007 (x 550), the island y ~1228-1664, the north shore ~1830 (all after
// l14-lake-south.mjs of 2026-12-15). Players landed in front of the Teslas of "Water back" and lost the crossing to
// "Water front", which lay in the line harbour -> island.
// Now, column by column over the lake (x 100-1165), the ends rounded off over TIP metres:
// - the south shore moves DS m south (x 550: 1007 -> 907), the island and the north shore DI m; the water south of
//   the island (the front lake) is the old one stretched, so it gets wider (~210 -> ~240 m); the strip the north
//   shore leaves becomes ground;
// - the mountain west of the lake (x 0-340, y 840-1220) shrinks to MOUNTAIN_SCALE towards its west side, so the
//   lake does not run into it;
// - the island gets a plateau RISE m higher than now north of a gently curved edge at y ~PLATEAU_Y; towards the
//   water it falls as a cliff CLIFF m wide, towards the beach in front as a steep edge, with two ramps up.
//   Why so wide: loading and unloading look neither at the terrain between ship and unit nor at the line of sight
//   (SyncItemContainer.allowedUnload, SyncBaseItem load: only range 20 m edge to edge and LAND at the unload spot),
//   so a narrow cliff would be unloaded over. A node is BLOCKED where its corners differ by >= 0.5 m
//   (TerrainUtil.WALL_HEIGHT_DIFF); the check below demands that no plateau LAND spot is within reach of a ship.
// Everything is computed from the heightmap of before (--base, or the server's on the first run).
//
// Goes together with l15-lake-cliff-db.mjs (objects, bots, regions, quest places).
//
// Usage:
//   node l15-lake-cliff.mjs                          # dry-run: check, stats, backup of the heightmap
//   node l15-lake-cliff.mjs --png <file>             # + picture x 0-1300 / y 250-1950, blocked island nodes brown
//   node l15-lake-cliff.mjs --columns <file>         # + the columns (for l15-lake-cliff-db.mjs)
//   node l15-lake-cliff.mjs --dump <file>            # + the heightmap after, raw
//   node l15-lake-cliff.mjs --deco <file>            # + the plants and stones for the treads (for l15-lake-cliff-db.mjs)
//   node l15-lake-cliff.mjs --apply                  # apply + upload; then warm-restart and a new minimap
//   node l15-lake-cliff.mjs --apply --base <backup>  # redo from the heightmap before an earlier run
//
// RAZARION_BASE_URL / RAZARION_ADMIN / RAZARION_PASSWORD as in raise-subregion1.mjs.

import { gunzipSync, gzipSync, deflateSync } from "node:zlib";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const BASE_URL = process.env.RAZARION_BASE_URL || "http://localhost:8080";
const ADMIN = process.env.RAZARION_ADMIN || "admin@admin.com";
const PASSWORD = process.env.RAZARION_PASSWORD || "1234";
const PLANET_ID = 117;
const APPLY = process.argv.includes("--apply");
const arg = (name) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null;

const H_PRECISION = 0.01, H_MIN = -200;
const toMeters = (u16) => u16 * H_PRECISION + H_MIN;
const toU16 = (m) => Math.max(0, Math.min(65535, Math.round((m - H_MIN) / H_PRECISION)));
const index = (x, y) => 25600 * (Math.floor(y / 160) * 32 + Math.floor(x / 160)) + (y % 160) * 160 + (x % 160);
const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.min(1, Math.max(0, t));
// deterministic value noise in [-1, 1] and its fractal sum
const hash = (ix, iy) => { let h = (ix * 374761393 + iy * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295 * 2 - 1; };
const noise = (x, y) => {
  const ix = Math.floor(x), iy = Math.floor(y), fx = smooth(x - ix), fy = smooth(y - iy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
};
const fbm = (x, y, octaves = 4) => { let s = 0, amp = 1, norm = 0; for (let o = 0; o < octaves; o++) { s += amp * noise(x * 2 ** o + o * 17.3, y * 2 ** o - o * 9.1); norm += amp; amp /= 2; } return Math.tanh(2.4 * s / norm); }; // ~[-1, 1]: the plain sum stays within +-0.5

// Lake
const LAKE_X0 = 100, LAKE_X1 = 1165;  // columns that are changed
const SCAN_Y0 = 990, SCAN_Y1 = 1950;  // where the lake's water is looked for
const ISLAND_X0 = 221, ISLAND_X1 = 1012;
const DS = 100, DI = 70, TIP = 120, BEACH = 30;
// Mountain
const MOUNTAIN = {x0: 0, x1: 340, y0: 840, y1: 1220, anchor: [20, 1010], scale: 0.55, ground: 2, edge: 40};
// Island plateau (coordinates after the move)
const PLATEAU_Y = 1300, PLATEAU_WAVE = 12, RISE = 30, CLIFF = 42, EDGE = 40;
// Natural look (2026-12-22, "looks poured in concrete"): the cliff line wanders (WARP m, only seawards, so no flat
// strip is left at the water for a ship to unload onto), its face is rough, the plateau top undulates. That needs the
// height: 20 m over 30 m left no room for any variation.
// The face falls in small irregular steps (2026-12-22, rocks set onto it "looked stuck on"): STEPS per cliff, their
// edges shifted by up to STEP_JITTER of a step and wandering along the coast, each step fading in and out, the riser's
// share and shape varying. Within a ship's reach (t < REACH_T) a tread is at most TREAD_MAX m deep, higher up deeper.
// Plants and a few stones grow on the treads (DECO, written for l15-lake-cliff-db.mjs). They are also what keeps a ship
// from unloading onto a tread: unloading needs the unit's footprint (TerrainAnalyzer.areaCheckNodes: 2x2 nodes for a
// Viper or Harvester, radius 1) all LAND, and a terrain object, plants included, blocks every node whose centre lies
// within its radius (buildBlockedNodeMask). Where a 2x2 of free LAND is still left in reach, the tread gets a gravel of
// +-GRAVEL m at its node corners, which makes each node there BLOCKED (its corners differ by 2 * GRAVEL >= 0.5 m).
const WARP = 10, ROUGH = 0.3, UNDULATE = 1.3;
const STEPS = 12, STEP_JITTER = 0.25, TREAD_MAX = 3.5, REACH_T = [0.78, 0.98], GRAVEL = 0.28;
// [terrain object id, its radius (as in TERRAIN_OBJECT), scale from, scale to]
const DECO_PLANTS = [[316, 0.45, 0.8, 1.2], [317, 0.5, 0.8, 1.2], [323, 0.45, 0.8, 1.2], [313, 0.5, 0.8, 1.1], [314, 0.45, 0.8, 1.2],
  [319, 0.4, 0.8, 1.2], [324, 0.5, 0.8, 1.2], [315, 0.55, 0.8, 1.1], [310, 0.5, 0.7, 1.0], [311, 0.85, 0.7, 1.0]];
const DECO_STONES = [[336, 0.25, 0.8, 1.3], [333, 0.3, 0.8, 1.3], [342, 0.4, 0.8, 1.2], [329, 0.85, 0.7, 1.0], [331, 1.25, 0.6, 0.9]];
// The front edge (to the beach, what the camera sees) bays in and out by up to FRONT_BAY m - not near the ramps,
// whose top must stay on the plateau; the ramps' sides fall away at FLANK_SLOPE m/m instead of standing vertical.
const FRONT_BAY = 16, RAMP_CALM = 40, FLANK_SLOPE = 1.1;
// where a ramp is still low (less than FLANK_OPEN m above the beach at its foot) its sides run out flat (FLANK_LOW m/m),
// so units landing left or right of it drive onto it from the side (2026-12-22: the steep sides walled off the ends of
// the beach). The check: from each of LANDINGS (the beach's west end, middle, east end) the plateau is reachable.
// an old raised pad of the beach (~6 m, x 447-500, y 1196-1250) stood beside the west ramp with a wall; its side
// towards the ramp becomes a slope of JOIN_SLOPE m/m, so it is flush with the ramp (2026-12-22, at 447:1227)
const JOINS = [{ramp: 0, y0: 1192, y1: 1262, x1: 510}], JOIN_SLOPE = 0.08, PAD_MIN = 4;
const FLANK_OPEN = [1.5, 6], FLANK_LOW = 0.3, LANDINGS = [[268, 1260], [290, 1235], [600, 1205], [930, 1255], [1000, 1290]];
const RAMPS = [[370, 440], [760, 830]];      // x of each ramp
const RAMP_Y0 = 1235, RAMP_TOP = 28;         // foot of the ramps; the top lies RAMP_TOP m behind the edge
const RAMP_FLAT = 20;                        // the plateau is levelled to the ramp's top over this
// flush at both ends (2026-12-22): the ramp starts FOOT_RUN m in front of RAMP_Y0, out on the low beach - the beach
// right in front of the island still has old raised pads (3-6 m, with edges) the ramp cuts through - at the beach's
// height there (averaged over FOOT_AVG m), blended in over FOOT_BLEND m; it eases in and out over RAMP_EASE of its
// length, so there is no kink at the foot or the top; behind the top it runs into the plateau's own surface, not into
// the cliff's steps
const FOOT_RUN = 43, FOOT_AVG = 8, FOOT_BLEND = 10, RAMP_EASE = 0.12;
const FOOT_FLAT = 30;   // the ramp runs flat at the beach's height this long before it rises: its open low sides reach the beach on both sides
// Water back moves onto the plateau (l15-lake-cliff-db.mjs): its ground levelled like on the island before
const WATER_BACK_FLAT = {x0: 584, x1: 692, y0: 1401, y1: 1509, blend: 20};
// Reach of a transporter (BASE_ITEM_ITEM_CONTAINER_TYPE.itemRange 20, transporter radius 2, Badger radius 1.2)
const LOAD_REACH = 20 + 2 + 1.2, SHIP_RADIUS = 2, UNIT_RADIUS = 1.2, MARGIN = 5;

async function auth() {
  const res = await fetch(`${BASE_URL}/rest/user/auth`, {
    method: "POST",
    headers: {Authorization: "Basic " + Buffer.from(`${ADMIN}:${PASSWORD}`).toString("base64")},
  });
  if (!res.ok) throw new Error(`auth ${res.status}`);
  return (await res.text()).trim();
}

const unpack = (buf) => buf.length === 5120 * 5120 * 2 ? buf : Buffer.from(gunzipSync(buf));
const res = await fetch(`${BASE_URL}/rest/terrainHeightMap/${PLANET_ID}`);
if (!res.ok) throw new Error(`download ${res.status}`);
const heightmap = unpack(Buffer.from(await res.arrayBuffer()));
const backup = join(tmpdir(), `heightmap-${PLANET_ID}-before-l15-lake-cliff-${Date.now()}.gz`);
writeFileSync(backup, gzipSync(heightmap));
const BASE = arg("--base") ? unpack(readFileSync(arg("--base"))) : Buffer.from(heightmap);
const h0 = (x, y) => toMeters(BASE.readUInt16LE(index(Math.max(0, Math.min(5119, x)), Math.max(0, Math.min(5119, Math.round(y)))) * 2));
const h0y = (x, y) => {
  const y0 = Math.floor(y), f = y - y0;
  return f === 0 ? h0(x, y0) : h0(x, y0) * (1 - f) + h0(x, y0 + 1) * f;
};

// --- the lake's columns, from the heightmap of before
const columns = new Map();
for (let x = LAKE_X0; x <= LAKE_X1; x++) {
  const runs = [];
  let inW = false, st = 0;
  for (let y = SCAN_Y0; y <= SCAN_Y1; y++) {
    const w = h0(x, y) < 0;
    if (w && !inW) { st = y; inW = true; }
    if (!w && inW) { runs.push([st, y - 1]); inW = false; }
  }
  if (inW) runs.push([st, SCAN_Y1]);
  if (!runs.length) continue;
  const hasIsland = x >= ISLAND_X0 && x <= ISLAND_X1 && runs.length >= 2;
  const t = clamp01(Math.min(x - LAKE_X0, LAKE_X1 - x) / TIP), k = (1 - Math.cos(Math.PI * t)) / 2;
  columns.set(x, {
    x, south: runs[0][0], north: runs[runs.length - 1][1],
    isl: hasIsland ? runs[0][1] + 1 : null, islN: hasIsland ? runs[runs.length - 1][0] - 1 : null,
    ds: DS * k, di: DI * k,
  });
}
if (columns.get(550).south < 1000) {
  console.log("the lake is already moved - nothing to do; --base <backup> redoes it");
  process.exit(0);
}

// --- the ground without the lake: the mountain shrunk, the old lake filled flat between its shores
function mountainAt(x, y) {
  const m = MOUNTAIN;
  if (x < m.x0 || x > m.x1 || y < m.y0 || y > m.y1) return null;
  const qx = Math.round(m.anchor[0] + (x - m.anchor[0]) / m.scale);
  const qy = Math.round(m.anchor[1] + (y - m.anchor[1]) / m.scale);
  const shrunk = m.ground + Math.max(0, h0(qx, qy) - m.ground);
  const d = Math.min(x - m.x0 + m.edge, m.x1 - x, y - m.y0, m.y1 - y);
  const w = smooth(clamp01(d / m.edge));
  return w * shrunk + (1 - w) * h0(x, y);
}
function ground(x, y) {
  const c = columns.get(x);
  if (c && y >= c.south - BEACH && y <= c.north + BEACH) {
    const a = h0(x, c.south - BEACH), z = h0(x, c.north + BEACH);
    const f = (y - (c.south - BEACH)) / (c.north - c.south + 2 * BEACH);
    return Math.max(1.5, a * (1 - f) + z * f);
  }
  const m = mountainAt(x, y);
  return m === null ? h0(x, y) : m;
}

// --- the lake moved: south shore -ds, island and north shore -di, the front lake stretched
function lakeAt(x, y) {
  const c = columns.get(x);
  if (!c) return ground(x, y);
  const S = c.south - c.ds, top = c.north - c.di;
  if (y < S - BEACH || y > top + BEACH) return ground(x, y);
  if (y < S) { const w = smooth((S - y) / BEACH); return (1 - w) * h0(x, c.south - (S - y)) + w * ground(x, y); }
  if (y > top) { const w = smooth((y - top) / BEACH); return (1 - w) * h0(x, y + c.di) + w * ground(x, y); }
  const oI = c.isl ?? c.north, I = c.isl ? c.isl - c.di : top;
  if (y < I) return h0y(x, c.south + (y - S) * (oI - c.south) / (I - S));
  return h0(x, y + c.di);
}

// --- grid of the area that gets the plateau
const GX0 = 100, GX1 = 1200, GY0 = 1000, GY1 = 1800, GW = GX1 - GX0 + 1, GH = GY1 - GY0 + 1;
const gi = (x, y) => (y - GY0) * GW + (x - GX0);
const L = new Float32Array(GW * GH);
for (let y = GY0; y <= GY1; y++) for (let x = GX0; x <= GX1; x++) L[gi(x, y)] = lakeAt(x, y);
function distanceFrom(seed) { // chamfer distance in m
  const D = new Float32Array(GW * GH).fill(1e9), s2 = Math.SQRT2;
  for (let i = 0; i < D.length; i++) if (seed(i)) D[i] = 0;
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x; let d = D[i];
    if (x > 0) d = Math.min(d, D[i - 1] + 1);
    if (y > 0) { d = Math.min(d, D[i - GW] + 1); if (x > 0) d = Math.min(d, D[i - GW - 1] + s2); if (x < GW - 1) d = Math.min(d, D[i - GW + 1] + s2); }
    D[i] = d;
  }
  for (let y = GH - 1; y >= 0; y--) for (let x = GW - 1; x >= 0; x--) {
    const i = y * GW + x; let d = D[i];
    if (x < GW - 1) d = Math.min(d, D[i + 1] + 1);
    if (y < GH - 1) { d = Math.min(d, D[i + GW] + 1); if (x < GW - 1) d = Math.min(d, D[i + GW + 1] + s2); if (x > 0) d = Math.min(d, D[i + GW - 1] + s2); }
    D[i] = d;
  }
  return D;
}
const dWater = distanceFrom(i => L[i] < 0);
// island = land inside the lake band of its column
const onIsland = (x, y) => {
  const c = columns.get(x);
  return !!c && x >= ISLAND_X0 - 10 && x <= ISLAND_X1 + 10 && y > c.south - c.ds && y < c.north - c.di && L[gi(x, y)] >= 0;
};
export const plateauEdge = (x) => PLATEAU_Y + PLATEAU_WAVE * Math.sin((x - 200) / 95);
const rampOf = (x) => RAMPS.find(([a, b]) => x >= a && x <= b);

/**
 * Height of the cliff (0 foot, 1 top) at t of its width, in irregular steps: each step j spans [b(j), b(j+1)] of
 * STEPS, rises gently over its tread and steeply over its riser; it starts and ends at its own level, so the cliff
 * still ends at 1 whatever the steps do.
 */
const stepEdge = (j, x, y) => j <= 0 ? 0 : j >= STEPS ? STEPS : j + STEP_JITTER * fbm(x / 55 + j * 5.3, y / 55 - j * 2.7, 2);
function cliffProfile(t, x, y, slope) {   // slope: the cliff's average slope here, m/m
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const u = t * STEPS;
  let k = Math.floor(u);
  if (u < stepEdge(k, x, y)) k--;
  else if (u >= stepEdge(k + 1, x, y)) k++;
  const b0 = stepEdge(k, x, y), w = stepEdge(k + 1, x, y) - b0, q = clamp01((u - b0) / w);
  const n = (sx, sy) => 0.5 + 0.5 * fbm(x / sx + k * 7.1, y / sx + k * 1.3 + sy, 2);
  const high = smooth(clamp01((t - REACH_T[0]) / (REACH_T[1] - REACH_T[0])));
  const strength = clamp01(1.5 * n(38, 0) - 0.15);                          // the step fades in and out along the coast
  const a = 1 - strength * (0.85 - 0.15 * n(29, 6.6));                      // share of the step's rise on its tread
  const depth = w * RISE / STEPS / slope;                                   // the step's depth in m
  let r = 0.2 + 0.25 * n(24, 4.4);                                          // share of the step's depth that is riser
  r = Math.min(0.85, Math.max(r, (1 - high) * (1 - TREAD_MAX / depth)));    // in reach: the tread no deeper than TREAD_MAX
  const e = clamp01((q - (1 - r)) / r), g = smooth(e ** (0.6 + 0.8 * n(17, 9.2)));  // the riser's shape: not symmetric
  return (b0 + w * (a * q + (1 - a) * g)) / STEPS;
}
// plateau rise per node (P: where in the cliff's width), and the height of each ramp's top
const R = new Float32Array(GW * GH), P = new Float32Array(GW * GH).fill(-1), plain = new Float32Array(GW * GH); // plain: the cliff without steps
const ramp = new Uint8Array(GW * GH), rampIn = new Uint8Array(GW * GH);   // rampIn: the driving surface only   // set by a ramp (its surface or its flanks)
for (let y = GY0; y <= GY1; y++) for (let x = GX0; x <= GX1; x++) {
  if (!onIsland(x, y)) continue;
  const i = gi(x, y);
  const warp = WARP * clamp01(0.5 + 0.5 * (0.75 * fbm(x / 45, y / 45) + 0.25 * fbm(x / 11, y / 11, 3)));
  const tBack = (dWater[i] + warp) / CLIFF;
  const nearRamp = Math.min(...RAMPS.map(([a, b]) => Math.max(a - x, x - b, 0)));
  const bay = FRONT_BAY * fbm(x / 60, 7.7, 3) + 4 * fbm(x / 15, 3.1, 2) + 1.5 * fbm(x / 5, y / 5, 2);
  const tFront = (y - plateauEdge(x) - bay * smooth(clamp01(nearRamp / RAMP_CALM))) / EDGE;
  P[i] = Math.min(tBack, tFront);
}
// the cliff's average slope here: where it is gentler (its line bends, the warp) a step is deeper
for (let y = GY0 + 1; y < GY1; y++) for (let x = GX0 + 1; x < GX1; x++) {
  const i = gi(x, y), t = P[i];
  if (t < 0) continue;
  const g = (P[i - 1] >= 0 && P[i + 1] >= 0 && P[i - GW] >= 0 && P[i + GW] >= 0) ? Math.hypot(P[i + 1] - P[i - 1], P[i + GW] - P[i - GW]) / 2 : 1 / CLIFF;
  const rise = (p) => RISE * p + UNDULATE * fbm(x / 70, y / 70, 3) * p + ROUGH * fbm(x / 6, y / 6, 2) * Math.sin(Math.PI * clamp01(t));
  R[i] = rise(cliffProfile(t, x, y, Math.max(0.2, RISE * g)));
  plain[i] = rise(clamp01(t));
}
const rampTop = RAMPS.map(([a, b]) => {
  const xm = Math.round((a + b) / 2), yt = Math.round(plateauEdge(xm) + RAMP_TOP), y0 = RAMP_Y0 - FOOT_RUN;
  let sum = 0, n = 0, foot = 0;
  for (let x = a; x <= b; x++) { sum += L[gi(x, yt)] + RISE; foot += L[gi(x, y0)] + R[gi(x, y0)]; n++; }
  return {a, b, yt, y0, top: sum / n, foot: foot / n};
});
// the plateau's surface (the cliff's rise at t = 1)
const plateauR = (x, y) => RISE + UNDULATE * fbm(x / 70, y / 70, 3);
// 0..1 along the ramp, straight in the middle, easing in at the foot and out at the top
const ease = (s) => {
  const e = RAMP_EASE, k = 1 / (2 * e * (1 - e));
  s = clamp01(s);
  return s < e ? k * s * s : s > 1 - e ? 1 - k * (1 - s) ** 2 : (s - e / 2) / (1 - e);
};
// the ramps: a slope from the beach to the plateau, levelled into the plateau behind it; their sides fall away into
// the cliff and the beach like an embankment, wavy, instead of standing as vertical walls
const groundAhead = (r, x) => {
  let sum = 0, n = 0;
  for (let y = r.y0 - 3; y <= r.y0; y++) for (let xx = x - FOOT_AVG; xx <= x + FOOT_AVG; xx++) { sum += L[gi(xx, y)] + R[gi(xx, y)]; n++; }
  return Math.max(0.6, sum / n);   // never under water, where the shore is near
};
// the ramp is 0-9 m wider on each side, varying along it
const widen = (s, y) => 3.5 * (1 + fbm(y / 14, s, 2)) + 1.5 * (1 + fbm(y / 5, s + 3.3, 2));
const rampSides = (r, y) => [r.a - widen(r.a / 7, y), r.b + widen(r.b / 7, y)];
for (const r of rampTop) {
  const reach = Math.ceil((r.top + 2) / FLANK_SLOPE) + 6;
  const ahead = new Map();
  for (let x = r.a - reach - 12; x <= r.b + reach + 12; x++) ahead.set(x, groundAhead(r, x));   // before R changes
  const height = (x, y) => { const g = ahead.get(Math.max(r.a - 12, Math.min(r.b + 12, x))); return g + (r.top - g) * ease((y - r.y0 - FOOT_FLAT) / (r.yt - r.y0 - FOOT_FLAT)); };
  for (let y = r.y0 - FOOT_BLEND; y <= r.yt + RAMP_FLAT; y++) for (let x = r.a - reach; x <= r.b + reach; x++) {
    // the ramp is 0-9 m wider on each side, varying along it; its surface undulates a little (stays LAND)
    const [wa, wb] = rampSides(r, y);
    const i = gi(x, y), inside = x >= wa && x <= wb && y >= r.y0;
    if (y < r.y0) {   // in front of the foot: the beach blends into the ramp's start
      if (x >= wa && x <= wb) R[i] += (height(x, r.y0) - L[i] - R[i]) * smooth((y - (r.y0 - FOOT_BLEND)) / FOOT_BLEND);
      continue;
    }
    const h = height(x, y) + 0.35 * fbm(x / 18, y / 18, 2) * clamp01((y - r.y0) / 15) * clamp01((r.yt - y) / 15);
    if (inside) {
      ramp[i] = 1;
      rampIn[i] = 1;
      if (y <= r.yt) { R[i] = h - L[i]; continue; }
      const w = smooth((y - r.yt) / RAMP_FLAT);   // behind the top: from the ramp's level into the plateau's surface
      R[i] = (1 - w) * (r.top - L[i]) + w * plateauR(x, y);
      continue;
    }
    const d = Math.max(wa - x, x - wb, 0) + 2 * fbm(x / 9, y / 9, 2) + 1;
    const steep = smooth(clamp01((h - ahead.get(Math.max(r.a - 12, Math.min(r.b + 12, x))) - FLANK_OPEN[0]) / (FLANK_OPEN[1] - FLANK_OPEN[0])));
    const slope = FLANK_LOW + (FLANK_SLOPE - FLANK_LOW) * steep;
    const flank = h - slope * (1 + 0.4 * steep * fbm(x / 30, y / 30, 2)) * Math.max(0, d) ** (1 + 0.15 * steep) - L[i];
    if (flank > R[i]) ramp[i] = 1;
    if (flank > R[i]) R[i] = y > r.yt ? R[i] + (flank - R[i]) * (1 - smooth((y - r.yt) / RAMP_FLAT)) : flank;
  }
}
// the pads beside a ramp: from the ramp's east side a slope up (or down) to the pad's own height
const dRamp = distanceFrom(i => rampIn[i] === 1);
for (const j of JOINS) {
  const r = rampTop[j.ramp];
  for (let y = j.y0; y <= j.y1; y++) {
    const edge = L[gi(r.b - 5, y)] + R[gi(r.b - 5, y)];                        // the ramp's surface in this row
    const fade = smooth(clamp01(Math.min(y - j.y0, j.y1 - y) / 6));          // no seam where the join ends
    for (let x = r.b; x <= j.x1; x++) {
      const i = gi(x, y);
      if (rampIn[i]) continue;
      const cur = L[i] + R[i], d = dRamp[i] * JOIN_SLOPE;
      if (cur < PAD_MIN) continue;                                           // only the pad, not the beach around it
      const target = cur > edge ? Math.min(cur, edge + d) : Math.max(cur, edge - d);
      if (target !== cur) { R[i] += (target - cur) * fade; ramp[i] = 1; }
    }
  }
}
{
  const f = WATER_BACK_FLAT;
  let sum = 0, n = 0;
  for (let y = f.y0; y <= f.y1; y++) for (let x = f.x0; x <= f.x1; x++) { sum += L[gi(x, y)] + R[gi(x, y)]; n++; }
  const level = sum / n;
  for (let y = f.y0 - f.blend; y <= f.y1 + f.blend; y++) for (let x = f.x0 - f.blend; x <= f.x1 + f.blend; x++) {
    const d = Math.max(f.x0 - x, x - f.x1, f.y0 - y, y - f.y1, 0);
    const w = smooth(1 - clamp01(d / f.blend)), i = gi(x, y);
    R[i] = w * (level - L[i]) + (1 - w) * R[i];
  }
  console.log(`Water back ground levelled to ${level.toFixed(1)} m`);
}
const finalAt = (x, y) => {
  if (x >= GX0 && x <= GX1 && y >= GY0 && y <= GY1) { const i = gi(x, y); return L[i] + R[i]; }
  return lakeAt(x, y);
};

// --- check: terrain types as TerrainAnalyzer.analyzeGround, then the reach of ships onto the plateau
const T = new Uint8Array(GW * GH); // 0 water, 1 land, 2 blocked
let dNotLand, dShip;
function classify() {
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x;
    if (x === GW - 1 || y === GH - 1) { T[i] = 2; continue; }
    const a = L[i] + R[i], b = L[i + 1] + R[i + 1], c = L[i + GW] + R[i + GW], d = L[i + GW + 1] + R[i + GW + 1];
    T[i] = (a + b + c + d) / 4 < 0 ? 0 : Math.max(a, b, c, d) - Math.min(a, b, c, d) < 0.5 ? 1 : 2;
  }
  const dNotWater = distanceFrom(i => T[i] !== 0);
  dNotLand = distanceFrom(i => T[i] !== 1);
  dShip = distanceFrom(i => T[i] === 0 && dNotWater[i] >= SHIP_RADIUS + 0.5);
}
// --- plants and stones on the treads (flat spots of the cliff), in groups
let seed = 20261223;
const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const rampZone = (x, y) => rampTop.some(r => x >= r.a - 8 && x <= r.b + 8 && y >= r.y0 - 15 && y <= r.yt + RAMP_FLAT + 10);
const noDeco = (x, y) => rampZone(x, y) || (x >= 320 && x <= 460 && y < RAMP_Y0 + 15)      // the landing beach of quest 505
  || (x >= WATER_BACK_FLAT.x0 - 10 && x <= WATER_BACK_FLAT.x1 + 10 && y >= WATER_BACK_FLAT.y0 - 10 && y <= WATER_BACK_FLAT.y1 + 10);
const tread = (i) => T[i] === 1 && P[i] > 0.02 && P[i] < 0.98 && R[i] >= 1.5 && !ramp[i];
const deco = [];
const blocked = new Uint8Array(GW * GH);   // nodes blocked by the deco, as buildBlockedNodeMask
function stamp([, x, y, , , radius]) {
  const tile = (v) => Math.floor(v / 160);
  for (let ny = Math.floor(y - radius - 1); ny <= Math.ceil(y + radius); ny++) for (let nx = Math.floor(x - radius - 1); nx <= Math.ceil(x + radius); nx++) {
    if (tile(nx) !== tile(x) || tile(ny) !== tile(y)) continue;   // an object blocks only in the tile of its centre
    if (Math.hypot(nx + 0.5 - x, ny + 0.5 - y) < radius) blocked[gi(nx, ny)] = 1;
  }
}
// tall palms only now and then (2026-12-22: "too much forest" at the west end, where the cliff wraps round the tip and
// its many treads got a plant each)
const TALL = new Set([310, 311]), TALL_SHARE = 0.3, CROWD_R = 6, CROWD_MAX = 4;
const crowd = new Map();   // deco per 4 m cell
const cell = (x, y) => Math.floor(x / 4) * 10000 + Math.floor(y / 4);
const crowdAt = (x, y) => { let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n += crowd.get(cell(x + dx * 4, y + dy * 4)) ?? 0; return n; };
function placeDeco(x, y, stoneShare, tallShare) {
  const stone = random() < stoneShare, list = stone ? DECO_STONES : DECO_PLANTS;
  let pick;
  do pick = list[Math.floor(random() * list.length)]; while (TALL.has(pick[0]) && random() >= tallShare);
  const [model, radius, s0, s1] = pick;
  const o = [model, x, y, random() * 2 * Math.PI, s0 + (s1 - s0) * random(), radius];
  deco.push(o);
  crowd.set(cell(x, y), (crowd.get(cell(x, y)) ?? 0) + 1);
  stamp(o);
}
classify();
for (let y = GY0 + 2; y < GY1 - 2; y++) for (let x = GX0 + 2; x < GX1 - 2; x++) {
  const i = gi(x, y);
  if (!tread(i) || noDeco(x, y)) continue;
  const group = 0.5 + 0.5 * fbm(x / 23, y / 23, 2);                    // some stretches green, others bare
  if (random() < 0.05 + 0.22 * group * group) placeDeco(x + random(), y + random(), 0.18, TALL_SHARE);
}
const decoGrown = deco.length;
// a ledge of the cliff a unit fits on, within a ship's reach (it would be stranded there): a 2x2 of LAND nodes no
// object blocks, as SyncItemContainer.allowedUnload asks for the smallest unit carried (radius 1)
const free = (i) => T[i] === 1 && !blocked[i];
const findLedges = () => {
  const found = [];
  for (let y = GY0; y < GY1 - 1; y++) for (let x = GX0; x < GX1 - 1; x++) {
    const i = gi(x, y);
    if (!(free(i) && free(i + 1) && free(i + GW) && free(i + GW + 1))) continue;
    if (R[i] < 2 || P[i] <= 0 || P[i] >= 1 || ramp[i] || ramp[i + 1] || ramp[i + GW] || ramp[i + GW + 1]) continue;
    if (Math.min(dShip[i], dShip[i + 1], dShip[i + GW], dShip[i + GW + 1]) < LOAD_REACH + MARGIN) found.push([x, y]);
  }
  return found;
};
// where a ledge is left, first a plant on it (if there is room for deco), else gravel
let gravel = 0;
const graveled = new Uint8Array(GW * GH);
for (let pass = 0, found = findLedges(); found.length && pass < 10; pass++, classify(), found = findLedges()) {
  for (const [lx, ly] of found) {
    const i = gi(lx, ly);
    if (blocked[i] || blocked[i + 1] || blocked[i + GW] || blocked[i + GW + 1]) continue;   // an earlier one of this pass
    // a low plant or a stone on it, unless it is crowded there already (within ~CROWD_R m)
    if (pass < 2 && !noDeco(lx, ly) && crowdAt(lx, ly) < CROWD_MAX * 2) { placeDeco(lx + 1, ly + 1, 0.25, 0); continue; }
    for (let y = ly - 1; y <= ly + 3; y++) for (let x = lx - 1; x <= lx + 3; x++) {
      const j = gi(x, y);
      if (P[j] > 0 && P[j] < 1 && !ramp[j] && !graveled[j]) { R[j] += ((x + y) & 1) ? GRAVEL : -GRAVEL; graveled[j] = 1; }
    }
    gravel++;
  }
}
// pockets: raised LAND the plateau and the beach do not reach (a deep tread, a corner of the west tip), big enough for a
// resource of the island's region (Razarion 150: radius 1 + 3 m to other items, TerrainAnalyzer area check) - a
// harvester could never get there. They get gravel, so nothing spawns there (2026-12-22, test against the PROD dump)
const POCKET_FIT = 3.5;
function findPockets() {
  const comp = new Int32Array(GW * GH).fill(-1), pockets = [];
  let id = 0;
  for (let s = 0; s < T.length; s++) {
    if (T[s] !== 1 || comp[s] >= 0) continue;
    const nodes = [s];
    comp[s] = id;
    for (let k = 0; k < nodes.length; k++) for (const j of [nodes[k] + 1, nodes[k] - 1, nodes[k] + GW, nodes[k] - GW]) if (j >= 0 && j < T.length && comp[j] < 0 && T[j] === 1) { comp[j] = id; nodes.push(j); }
    id++;
    if (nodes.includes(gi(600, 1450)) || nodes.includes(gi(600, 1205))) continue;   // the plateau with the beach
    if (!nodes.some(i => P[i] > 0 && R[i] > 3 && dNotLand[i] >= POCKET_FIT)) continue;
    pockets.push(nodes);
  }
  return pockets;
}
let pocketNodes = 0;
for (let pass = 0, found = findPockets(); found.length && pass < 4; pass++, classify(), found = findPockets()) {
  for (const nodes of found) for (const i of nodes) {
    const x = i % GW + GX0, y = Math.floor(i / GW) + GY0;
    for (const j of [i, i + 1, i + GW, i + GW + 1]) {   // the node's corners
      const jx = j % GW + GX0, jy = Math.floor(j / GW) + GY0;
      if (!graveled[j] && !ramp[j]) { R[j] += ((jx + jy) & 1) ? GRAVEL : -GRAVEL; graveled[j] = 1; }
    }
    pocketNodes++;
  }
}
const pocketsLeft = findPockets();
console.log(`pockets: ${pocketNodes} nodes of cut-off raised land graveled, ${pocketsLeft.length} left`);
const ledges = findLedges();
let worst = {d: 1e9}, ramps = 0;
for (let y = GY0; y < GY1; y++) for (let x = GX0; x < GX1; x++) {
  const i = gi(x, y);
  if (T[i] === 1 && dNotLand[i] >= UNIT_RADIUS + 0.5 && P[i] >= 1 && dShip[i] < worst.d) worst = {d: dShip[i], x, y};
}
const rampRows = {};
for (const r of rampTop) for (let y = r.y0 - 2; y <= r.yt + RAMP_FLAT + 15; y++) for (let x = r.a + 3; x <= r.b - 3; x++) if (T[gi(x, y)] !== 1) { ramps++; rampRows[r.a + ":" + y] = (rampRows[r.a + ":" + y] || "") + x + ","; }
if (ramps) console.log("ramp rows not land:", JSON.stringify(rampRows));
// beach -> plateau over land, from each landing place (the LAND node nearest to it)
const reaches = LANDINGS.map(([lx, ly]) => {
  let start = -1, best = 1e9;
  for (let y = ly - 25; y <= ly + 25; y++) for (let x = lx - 25; x <= lx + 25; x++) { const i = gi(x, y), dd = Math.hypot(x - lx, y - ly); if (T[i] === 1 && R[i] < 3 && dd < best) { best = dd; start = i; } }
  if (start < 0) return false;
  const seen = new Uint8Array(GW * GH), stack = [start];
  seen[start] = 1;
  while (stack.length) {
    const i = stack.pop();
    if (P[i] >= 1 && R[i] >= RISE * 0.75 && Math.floor(i / GW) + GY0 > 1420) return true;
    for (const j of [i + 1, i - 1, i + GW, i - GW]) if (j >= 0 && j < T.length && !seen[j] && T[j] === 1) { seen[j] = 1; stack.push(j); }
  }
  return false;
});
const reached = reaches.every(Boolean);
// ramp -> pad (447:1227): a straight drive east over LAND
const joinOk = JOINS.every(j => { for (let x = 438; x <= 475; x++) if (T[gi(x, 1227)] !== 1) return false; return true; });
console.log(`ramp -> pad at 1227 over land: ${joinOk}`);
const ok = worst.d >= LOAD_REACH + MARGIN && ramps === 0 && reached && joinOk && pocketsLeft.length === 0 && ledges.length === 0;
console.log(`cliff: ${ledges.length} ledges a unit fits on within a ship's reach${ledges.length ? ` (first at ${ledges[0]})` : ""}; deco ${decoGrown} + ${deco.length - decoGrown} set onto ledges, gravel on ${gravel}`);
console.log(`plateau: nearest land spot to a ship's centre ${worst.d.toFixed(1)} m at (${worst.x},${worst.y}), needs >= ${LOAD_REACH + MARGIN}`);
console.log(`ramps: ${ramps} non-land nodes inside; beach -> plateau over land from ${LANDINGS.map((l, k) => `(${l}) ${reaches[k]}`).join(", ")}; ramp tops ${rampTop.map(r => `x ${r.a}-${r.b} y ${r.yt} ${r.foot.toFixed(1)}->${r.top.toFixed(1)} m`).join(", ")}`);
if (!ok && (APPLY || !process.env.L15_DEBUG)) { console.log("CHECK FAILED - nothing written"); process.exit(1); }

if (arg("--deco")) writeFileSync(arg("--deco"), deco.map(([m, x, y, r, sc]) => [m, x, y, r, sc].map(v => Math.round(v * 1000) / 1000).join("\t")).join("\n") + "\n");
console.log(`deco: ${deco.length} plants and stones on the treads`);

// --- write
let raised = 0, lowered = 0;
for (let y = 840; y <= SCAN_Y1; y++) for (let x = 0; x <= 1240; x++) {
  const u16 = toU16(finalAt(x, y)), before = heightmap.readUInt16LE(index(x, y) * 2);
  if (u16 !== before) { heightmap.writeUInt16LE(u16, index(x, y) * 2); if (u16 > before) raised++; else lowered++; }
}
const mid = columns.get(550);
console.log(`${BASE_URL}: ${raised} nodes raised, ${lowered} lowered; south shore at x 550 ${mid.south} -> ${mid.south - mid.ds}; backup: ${backup}`);
if (arg("--columns")) writeFileSync(arg("--columns"), JSON.stringify({DS, DI, BEACH, columns: [...columns.values()]}));
if (arg("--dump")) writeFileSync(arg("--dump"), heightmap);

if (arg("--png")) {
  const col = v => v < -6 ? [24, 52, 82] : v < 0 ? [44, 86, 120] : v < 2 ? [92, 118, 78] : v < 6 ? [106, 124, 80] : v < 12 ? [124, 128, 84] : v < 25 ? [146, 132, 100] : v < 40 ? [176, 170, 164] : [205, 200, 195];
  const PX0 = 0, PX1 = 1300, PY0 = 250, PY1 = 1950, S = 2, pw = (PX1 - PX0) / S, ph = (PY1 - PY0) / S;
  const raw = Buffer.alloc((pw * 3 + 1) * ph);
  for (let py = 0; py < ph; py++) for (let px = 0; px < pw; px++) {
    const x = PX0 + px * S, y = PY1 - 1 - py * S;
    let rgb = col(toMeters(heightmap.readUInt16LE(index(x, y) * 2)));
    if (x >= GX0 && x < GX1 && y >= GY0 && y < GY1 && T[gi(x, y)] === 2 && R[gi(x, y)] > 0) rgb = [90, 52, 30];
    const o = py * (pw * 3 + 1) + 1 + px * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2];
  }
  const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(pw, 0); ihdr.writeUInt32BE(ph, 4); ihdr[8] = 8; ihdr[9] = 2;
  writeFileSync(arg("--png"), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

if (!APPLY) {
  console.log("dry-run - nothing uploaded (use --apply)");
} else {
  const token = await auth();
  const up = await fetch(`${BASE_URL}/rest/editor/planeteditor/updateCompressedHeightMap/${PLANET_ID}`, {
    method: "POST",
    headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream"},
    body: gzipSync(heightmap),
  });
  if (!up.ok) throw new Error(`upload ${up.status}`);
  console.log("uploaded - now warm-restart the planet and make a new minimap");
}
