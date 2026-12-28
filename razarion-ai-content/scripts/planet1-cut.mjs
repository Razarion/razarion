// Planet 1 of the planet split (docs/game-design/planet-split.md §4, §8), 2026-12-27: a 1280 x 1280 cut of
// planet 117 whose north becomes sea, with a round headland in the middle as the place of the departure.
// Changes nothing itself: reads from a running server, writes files.
//
//   node planet1-cut.mjs --server http://127.0.0.1:8081 --objects objects117.tsv --out <dir>
//
//   --server   a server that serves planet 117 (/rest/terrainHeightMap/117, /rest/image/minimap/117)
//   --objects  SELECT id, x, y FROM TERRAIN_OBJECT_POSITION WHERE planet = 117 AND x < 1280 AND y < 1280 (mariadb -N)
//   --out      directory for
//                planet1-heightmap.gz  POST /rest/editor/planeteditor/updateCompressedHeightMap/{planetId}
//                planet1-minimap.jpg   PUT  /rest/editor/planeteditor/updateMiniMapImage/{planetId} as data url
//                planet1-objects.txt   ids of the 117 terrain objects that stay: on land the cut did not reshape
//                planet1-preview.png   a look at it, north up
//   --sql      with --objects: also planet1.sql, which creates planet 1 under this id in one go - the planet, its
//              limitations and terrain objects copied from 117, the height map and the minimap - for the rollout
//              (razarion-server/docker/planet-split/README.md), where no server may run a planet without a map
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import sharp from 'sharp';

const arg = (name) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null;
const server = arg('--server') ?? 'http://127.0.0.1:8081';
const out = arg('--out') ?? '.';
mkdirSync(out, { recursive: true });

// Height map layout (TerrainUtil): tiles row-major, 160 x 160 nodes of 1 m each, uint16 = (height + 200) * 100.
const N = 160, S = 1280, T1 = S / N, SOURCE_PLANET = 117;
const index = (tiles, x, y) => ((Math.floor(y / N) * tiles + Math.floor(x / N)) * N + (y % N)) * N + (x % N);
const fetchBytes = async (url) => {
  const response = await fetch(server + url);
  if (!response.ok) throw new Error(url + ': ' + response.status);
  return Buffer.from(await response.arrayBuffer());
};
let src = await fetchBytes('/rest/terrainHeightMap/' + SOURCE_PLANET);
if (src[0] === 0x1f && src[1] === 0x8b) src = gunzipSync(src);
const T0 = Math.round(Math.sqrt(src.length / 2) / N);
const h0 = (x, y) => src.readUInt16LE(index(T0, x, y) * 2) * 0.01 - 200;

// --- the north: a wavy coast line, the land eased down to a beach in front of it, sea behind it
const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const BLEND = 70;          // m of land eased towards the beach height before the coast line
const BEACH = 0.6;         // m above water at the coast line
const SEA_DEPTH = 10;
const coast = x => 905 + 22 * Math.sin(x / 83) + 11 * Math.sin(x / 31 + 1.3) + 6 * Math.sin(x / 13 + 0.4);
// The headland: a half disc on the coast, its tip at HTIP, a flat plateau with soft sides.
const HX = 640, HW = 110, HTIP = 1040, PLATEAU = 3.0;
const headland = x => { const d = Math.abs(x - HX) / HW; return d >= 1 ? 0 : (HTIP - coast(x)) * Math.sqrt(1 - d * d) * smooth((1 - d) / 0.2); };  // the foot eased into the coast

const h = new Float32Array(S * S);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const c = coast(x), head = headland(x), shore = c + head;
  // 0 off the headland, 1 on its body: by the distance from its axis, so the plateau rises over ~40 m
  const p = smooth((1 - Math.abs(x - HX) / HW) / 0.35);
  const target = BEACH + (PLATEAU - BEACH) * p;      // the height the land is eased to
  let v;
  if (y < c - BLEND) v = h0(x, y);
  else if (y < c) v = h0(x, y) * (1 - smooth((y - (c - BLEND)) / BLEND)) + target * smooth((y - (c - BLEND)) / BLEND);
  else if (y < shore) v = target;
  else {
    const d = y - shore;
    v = Math.max(-SEA_DEPTH, target - d * (0.12 + 0.5 * p) - 0.5) + 0.6 * Math.sin(x / 17) * Math.sin(y / 23) * smooth(d / 30);
  }
  h[y * S + x] = v;
}

const raw = Buffer.alloc(S * S * 2);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  raw.writeUInt16LE(Math.max(0, Math.min(65535, Math.round((h[y * S + x] + 200) * 100))), index(T1, x, y) * 2);
}
writeFileSync(out + '/planet1-heightmap.gz', gzipSync(raw));
const reshaped = (x, y) => Math.abs(h[y * S + x] - h0(x, y)) >= 0.3;

// --- terrain objects: the ones on land that stays as it was
const objects = arg('--objects');
let keptObjects = null;
if (objects) {
  const keep = [];
  for (const line of readFileSync(objects, 'utf8').trim().split('\n')) {
    const [id, xs, ys] = line.split('\t');
    const x = Math.floor(+xs), y = Math.floor(+ys);
    if (x >= 0 && y >= 0 && x < S && y < S && h[y * S + x] > 0.3 && !reshaped(x, y)) keep.push(id);
  }
  writeFileSync(out + '/planet1-objects.txt', keep.join(','));
  console.log('terrain objects kept', keep.length);
  keptObjects = keep;
}

// --- minimap: 117's cut to the square (it covers the whole planet, north up), reshaped parts repainted
const MM = 2048;
const mm117 = await fetchBytes('/rest/image/minimap/' + SOURCE_PLANET);
const meta = await sharp(mm117).metadata();
const part = Math.round(meta.width * S / (T0 * N));
const img = await sharp(mm117).extract({ left: 0, top: meta.height - part, width: part, height: part })
  .resize(MM, MM, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
const lerp = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
for (let py = 0; py < MM; py++) {
  const y = Math.min(S - 1, Math.floor((MM - 1 - py) * S / MM));
  for (let px = 0; px < MM; px++) {
    const x = Math.min(S - 1, Math.floor(px * S / MM));
    if (!reshaped(x, y)) continue;
    const v = h[y * S + x];
    const c = v < 0 ? lerp([70, 130, 200], [25, 55, 135], Math.min(1, -v / 6)) : v < 0.4 ? [205, 195, 150] : [128, 155, 82];
    const i = (py * MM + px) * 3;
    img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2];
  }
}
await sharp(img, { raw: { width: MM, height: MM, channels: 3 } }).jpeg({ quality: 85 }).toFile(out + '/planet1-minimap.jpg');

// --- preview, north up, hill shaded
const WATER = [[-30, [22, 58, 110]], [-8, [34, 90, 150]], [-1.5, [60, 130, 185]], [0, [90, 160, 200]]];
const LAND = [[0, [222, 205, 160]], [0.25, [205, 195, 140]], [0.6, [140, 168, 90]], [8, [125, 160, 82]], [20, [105, 140, 72]], [40, [130, 115, 95]], [70, [170, 165, 160]]];
const stops = (v, s) => { for (let i = 1; i < s.length; i++) if (v <= s[i][0]) return lerp(s[i - 1][1], s[i][1], (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0])); return s.at(-1)[1]; };
const g = (x, y) => h[Math.max(0, Math.min(S - 1, y)) * S + Math.max(0, Math.min(S - 1, x))];
const preview = Buffer.alloc(S * S * 3);
for (let py = 0; py < S; py++) {
  const y = S - 1 - py;
  for (let x = 0; x < S; x++) {
    const z = g(x, y), nx = -(g(x + 1, y) - g(x - 1, y)) / 2, ny = -(g(x, y + 1) - g(x, y - 1)) / 2;
    const shade = Math.max(0, (nx * -0.6 + ny * 0.6 + 0.55) / (Math.hypot(nx, ny, 1) * Math.hypot(0.6, 0.6, 0.55)));
    const c = z < 0 ? stops(z, WATER) : stops(z, LAND), k = z < 0 ? 0.85 + 0.15 * shade / 0.54 : 0.55 + 0.45 * shade / 0.54;
    for (let j = 0; j < 3; j++) preview[(py * S + x) * 3 + j] = Math.min(255, c[j] * k);
  }
}
await sharp(preview, { raw: { width: S, height: S, channels: 3 } }).resize(800, 800).png().toFile(out + '/planet1-preview.png');
const sqlPlanet = arg('--sql');
if (sqlPlanet && keptObjects) {
  const P = +sqlPlanet, columns = 'ambientA, ambientB, ambientG, ambientR, diffuseA, diffuseB, diffuseG, diffuseR, houseSpace, ' +
    'lightDirectionX, lightDirectionY, lightDirectionZ, shadowAlpha, startRazarion, groundConfig_id, startBaseItemType_id, waterConfig_id, maxRazarion';
  writeFileSync(out + '/planet1.sql', [
    `-- Planet 1 of the planet split, generated by razarion-ai-content/scripts/planet1-cut.mjs from planet ${SOURCE_PLANET}.`,
    `-- Creates planet ${P}; fails if the id is taken. Undo: DELETE FROM TERRAIN_OBJECT_POSITION WHERE planet = ${P};`,
    `-- DELETE FROM PLANET_LIMITATION WHERE PlanetEntity_id = ${P}; DELETE FROM PLANET WHERE id = ${P};`,
    'START TRANSACTION;',
    `INSERT INTO PLANET (id, internalName, width, height, pvp, ${columns})`,
    `SELECT ${P}, 'Planet 1', ${S}, ${S}, b'0', ${columns} FROM PLANET WHERE id = ${SOURCE_PLANET};`,
    `INSERT INTO PLANET_LIMITATION (PlanetEntity_id, itemTypeLimitation, baseItemTypeEntityId)`,
    `SELECT ${P}, itemTypeLimitation, baseItemTypeEntityId FROM PLANET_LIMITATION WHERE PlanetEntity_id = ${SOURCE_PLANET};`,
    'INSERT INTO TERRAIN_OBJECT_POSITION (x, y, terrainObjectEntity_id, planet, rotationX, rotationY, rotationZ, scaleX, scaleY, scaleZ, internalName)',
    `SELECT x, y, terrainObjectEntity_id, ${P}, rotationX, rotationY, rotationZ, scaleX, scaleY, scaleZ, internalName`,
    `FROM TERRAIN_OBJECT_POSITION WHERE planet = ${SOURCE_PLANET} AND id IN (${keptObjects.join(',')});`,
    // Digests stay empty: the server computes them on the first request (PlanetCrudService)
    `UPDATE PLANET SET compressedHeightMap = 0x${readFileSync(out + '/planet1-heightmap.gz').toString('hex')}, heightMapDigest = NULL,`,
    `  miniMapImage = 0x${readFileSync(out + '/planet1-minimap.jpg').toString('hex')}, miniMapDigest = NULL WHERE id = ${P};`,
    'COMMIT;', ''].join('\n'));
  console.log('planet1.sql for planet', P);
}
let land = 0; for (const v of h) if (v > 0) land++;
console.log('land', (100 * land / h.length).toFixed(1) + '%');
