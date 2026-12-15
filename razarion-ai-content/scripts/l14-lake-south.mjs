// The lake of L14 (harbour quest 501) stretched to the south, its island centred in it, the mountain west of it
// smaller (2026-12-15, north flow L10 -> L14).
//
// The player comes from the L13 Badgers at (540,722) / (836,710); the lake's south shore was 516 / 545 m away and
// the water south of the island only 90-110 m wide, too little room for the Hydra bots. Now:
// - the lake is stretched to the south from its north shore (y 1866, unchanged): every column of it by K, so the
//   middle of the south shore goes from y 1240 to 1010; the two tips (x 108 / 1150) round off over TIP metres;
// - the island in the lake (x 221-1012) is moved ISLAND_SHIFT metres south as a whole, so the water round it is
//   about as wide in the north as in the south (~200 m south);
// - the water itself is the old water stretched (south strip, north strip, the single strip at the tips), so the
//   depths and the beaches stay what they were; the old south beach is laid in front of the new shore and runs
//   into the ground that is there over BEACH metres;
// - the grey mountain west of the lake (x 0-474, y 790-1316, up to 56 m) shrinks to MOUNTAIN_SCALE towards an
//   anchor on its west side, smoothed into the ground round it over MOUNTAIN_EDGE metres.
// Everything is computed from the heightmap of before (--base, or the server's on the first run): the island is
// found as the land between the first and the last water of each column.
//
// Goes together with razarion-server/docker/l14-lake-south.sql (bots, quest places, resource region) and
// l14-lake-south-objects.mjs (terrain objects: the island's move with it, the ones in the new water go).
//
// Usage:
//   node l14-lake-south.mjs                           # dry-run: stats, backup of the heightmap
//   node l14-lake-south.mjs --png <file>              # + preview of x 0-1240 / y 700-1950
//   node l14-lake-south.mjs --columns <file>          # + the columns (old/new shore and island) as JSON
//   node l14-lake-south.mjs --apply                   # apply + upload; then warm-restart and a new minimap
//   node l14-lake-south.mjs --apply --base <backup>   # redo from the heightmap before an earlier run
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

// Lake
const LAKE_X0 = 108, LAKE_X1 = 1136;     // columns that are changed (the east bay beyond 1150 is the sea)
const SCAN_Y0 = 1150, SCAN_Y1 = 1950;    // where the lake's water is looked for
const YN = 1866;                         // north shore, stays
const K = (YN - 1010) / (YN - 1240);     // middle of the south shore 1240 -> 1010
const TIP = 140;                         // the tips round off over this
const ISLAND_X0 = 221, ISLAND_X1 = 1012; // columns with the island
export const ISLAND_SHIFT = 115;
const BEACH = 30;
// Mountain
const MOUNTAIN = {x0: 0, x1: 540, y0: 760, y1: 1360};
const MOUNTAIN_ANCHOR = [40, 1050];
const MOUNTAIN_SCALE = 0.6;
const MOUNTAIN_GROUND = 2;               // the ground the mountain stands on
const MOUNTAIN_EDGE = 40;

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
const backup = join(tmpdir(), `heightmap-${PLANET_ID}-before-l14-lake-south-${Date.now()}.gz`);
writeFileSync(backup, gzipSync(heightmap));
// A copy: the island, the strips and the mountain are read from other rows than written.
const BASE = arg("--base") ? unpack(readFileSync(arg("--base"))) : Buffer.from(heightmap);
const h0 = (x, y) => toMeters(BASE.readUInt16LE(index(x, y) * 2));
// linear between two nodes of a column
const h0y = (x, y) => {
  const y0 = Math.floor(y), f = y - y0;
  return f === 0 ? h0(x, y0) : h0(x, y0) * (1 - f) + h0(x, y0 + 1) * f;
};

// --- the lake's columns, from the heightmap of before
const columns = [];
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
  const south = runs[0][0], north = runs[runs.length - 1][1];
  const t = clamp01(Math.min(x - LAKE_X0, 1150 - x) / TIP);
  const newSouth = Math.round(south - (YN - south) * (K - 1) * (1 - Math.cos(Math.PI * t)) / 2);
  const hasIsland = x >= ISLAND_X0 && x <= ISLAND_X1 && runs.length >= 2;
  const island = hasIsland ? [runs[0][1] + 1, runs[runs.length - 1][0] - 1] : null;
  columns.push({x, south, north, newSouth, island, newIsland: island ? [island[0] - ISLAND_SHIFT, island[1] - ISLAND_SHIFT] : null});
}
if (columns.find(c => c.x === 550).south < 1150 + 40) {
  console.log("the lake is already stretched - nothing to do; --base <backup> redoes it");
  process.exit(0);
}

// --- mountain: shrunk towards its anchor
function mountainAt(x, y) {
  const m = MOUNTAIN;
  if (x < m.x0 || x > m.x1 || y < m.y0 || y > m.y1) return null;
  const qx = Math.round(MOUNTAIN_ANCHOR[0] + (x - MOUNTAIN_ANCHOR[0]) / MOUNTAIN_SCALE);
  const qy = Math.round(MOUNTAIN_ANCHOR[1] + (y - MOUNTAIN_ANCHOR[1]) / MOUNTAIN_SCALE);
  // what lies beyond the box is sampled too (the foothills): no edge where the scaled box ends
  const shrunk = MOUNTAIN_GROUND + Math.max(0, h0(Math.max(0, Math.min(5119, qx)), Math.max(0, qy)) - MOUNTAIN_GROUND);
  // to the ground round it at the edge of the box (x0 is the island's west coast: no edge there)
  const d = Math.min(x - m.x0 + MOUNTAIN_EDGE, m.x1 - x, y - m.y0, m.y1 - y);
  const w = smooth(clamp01(d / MOUNTAIN_EDGE));
  return w * shrunk + (1 - w) * h0(x, y);
}
const h1 = (x, y) => { const m = mountainAt(x, y); return m === null ? h0(x, y) : m; };

// --- lake
function lakeAt(c, y) {
  if (y > c.north || y < c.newSouth - BEACH) return null;
  if (y < c.newSouth) {
    // the old beach in front of the new shore, into the ground that is there
    const beach = h0(c.x, c.south - (c.newSouth - y));
    const w = smooth((c.newSouth - y) / BEACH);
    return (1 - w) * beach + w * h1(c.x, y);
  }
  if (!c.island) return h0y(c.x, c.south + (y - c.newSouth) * (c.north - c.south) / (c.north - c.newSouth));
  const [iS, iN] = c.island, [nS, nN] = c.newIsland;
  if (y < nS) return h0y(c.x, c.south + (y - c.newSouth) * (iS - c.south) / (nS - c.newSouth));
  if (y <= nN) return h0(c.x, y + ISLAND_SHIFT);
  return h0y(c.x, iN + (y - nN) * (c.north - iN) / (c.north - nN));
}

const byX = new Map(columns.map(c => [c.x, c]));
let raised = 0, lowered = 0, water = 0;
const Y0 = Math.min(MOUNTAIN.y0, ...columns.map(c => c.newSouth - BEACH)), Y1 = SCAN_Y1;
for (let y = Y0; y <= Y1; y++) {
  for (let x = 0; x <= 1240; x++) {
    const c = byX.get(x);
    const lake = c ? lakeAt(c, y) : null;
    const target = lake !== null ? lake : h1(x, y);
    const u16 = toU16(target);
    const before = heightmap.readUInt16LE(index(x, y) * 2);
    if (u16 !== before) {
      heightmap.writeUInt16LE(u16, index(x, y) * 2);
      if (u16 > before) raised++; else lowered++;
    }
    if (target < 0) water++;
  }
}
const mid = byX.get(550);
console.log(`${BASE_URL}: ${raised} nodes raised, ${lowered} lowered, ${water} under water; south shore at x 550 ${mid.south} -> ${mid.newSouth}; backup: ${backup}`);
if (arg("--columns")) writeFileSync(arg("--columns"), JSON.stringify({ISLAND_SHIFT, ISLAND_X0, ISLAND_X1, columns}));
if (arg("--dump")) writeFileSync(arg("--dump"), heightmap);

if (arg("--png")) {
  const at = (x, y) => toMeters(heightmap.readUInt16LE(index(x, y) * 2));
  const col = v => v < -6 ? [24, 52, 82] : v < 0 ? [44, 86, 120] : v < 4 ? [92, 118, 78] : v < 12 ? [118, 128, 84] : v < 25 ? [140, 128, 98] : [170, 166, 160];
  const PX0 = 0, PX1 = 1240, PY0 = 700, PY1 = 1950, S = 2;
  const pw = (PX1 - PX0) / S, ph = (PY1 - PY0) / S;
  const raw = Buffer.alloc((pw * 3 + 1) * ph);
  for (let py = 0; py < ph; py++) {
    const gy = PY1 - 1 - py * S;
    for (let px = 0; px < pw; px++) {
      const [r, g, b] = col(at(PX0 + px * S, gy));
      const o = py * (pw * 3 + 1) + 1 + px * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(pw, 0); ihdr.writeUInt32BE(ph, 4); ihdr[8] = 8; ihdr[9] = 2;
  writeFileSync(arg("--png"), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

if (!APPLY) {
  console.log("dry-run - nothing uploaded (use --apply)");
} else if (raised + lowered === 0) {
  console.log("already there - nothing to upload");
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
