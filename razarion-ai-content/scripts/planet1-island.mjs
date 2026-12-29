// Planet 1 as one round island (layout in planet1-island-layout.mjs), 2026-12-29, draft. Makes a planet of its own, the
// planet that is live stays as it is. Changes nothing itself: writes files.
//
//   node planet1-island.mjs --out <dir> [--planet 120] [--source 119]
//
//   planet1-island-heightmap.gz   the height map
//   planet1-island-minimap.jpg    the minimap, north up
//   planet1-island-preview.png    a look at it, hill shaded, 1 px = 1 m, north up
//   planet1-island.sql            creates planet --planet: values and limitations copied from planet --source, terrain
//                                 objects, height map and minimap. Fails if the id is taken.
//   planet1-island-switch.sql     puts server game engine 3 and the start on the new planet, and moves the limits and
//                                 unlocks of the levels to the island's quest order. The bots, boxes and quests come
//                                 after it with planet1-island-config.mjs.
//
// Stops if the terrain breaks a rule: every cell passable (corners less than 0.5 m apart, TerrainAnalyzer), the island,
// each target island and the sea in one piece, room at every start spot.
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { CAMP_R, FIELD, R, SECTORS, SIZE as S, TARGET_ISLAND_R, at, polar, shoreR, spawns, targetIsland, waterBot } from './planet1-island-layout.mjs';

const arg = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const out = arg('--out', '.'), PLANET = +arg('--planet', 120), SOURCE = +arg('--source', 119);
if (!Number.isInteger(PLANET) || !Number.isInteger(SOURCE)) throw new Error('--planet and --source are ids');
mkdirSync(out, { recursive: true });

let seed = 20261229;
const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const smooth = (t) => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

// Value noise on a seeded grid
const G = 64, grid = Float32Array.from({ length: G * G }, random);
const noise = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j);
  const n = (a, b) => grid[((b % G + G) % G) * G + (a % G + G) % G];
  return lerp(lerp(n(i, j), n(i + 1, j), u), lerp(n(i, j + 1), n(i + 1, j + 1), u), v);
};
const fbm = (x, y) => noise(x, y) * 0.6 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.28 + noise(x * 4.3 + 1, y * 4.3 + 9) * 0.12;

// --- height map: distance to the shore (positive on land) -> height
const islands = SECTORS.map(targetIsland);
function shoreDistance(x, y) {
  const { r, deg } = polar(x, y);
  let d = shoreR(deg) - r;
  islands.forEach((c, i) => {
    const a = Math.atan2(y - c.y, x - c.x);
    d = Math.max(d, TARGET_ISLAND_R + 3 * Math.sin(3 * a + i) + 1.5 * Math.sin(5 * a + 2 * i) - Math.hypot(x - c.x, y - c.y));
  });
  return d;
}
const h = new Float32Array(S * S);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const d = shoreDistance(x, y), { r } = polar(x, y);
  let v;
  if (d >= 0) {
    v = 0.05 + 1.05 * smooth(d / 22);                                     // the sand band, then low land
    v += smooth((d - 22) / 20) * (fbm(x / 40, y / 40) - 0.5) * 0.7;       // hardly any relief where the bases stand
    v += smooth((R - 90 - r) / 100) * (1 + 6 * fbm(x / 58 + 20, y / 58));    // the hills in the middle
  } else {
    v = Math.max(-10, 0.05 + d * 0.13) + smooth((-d - 40) / 60) * (fbm(x / 50, y / 50) - 0.5) * 2;
  }
  if (v < -5) v = Math.round(v * 10) / 10;                                // nobody sees it, and it keeps the download small
  h[y * S + x] = v;
}

// --- checks
const cell = (x, y) => {
  const a = h[y * S + x], b = h[y * S + x + 1], c = h[(y + 1) * S + x], d = h[(y + 1) * S + x + 1];
  if ((a + b + c + d) / 4 < 0) return 'W';
  return Math.max(a, b, c, d) - Math.min(a, b, c, d) < 0.5 ? 'L' : 'B';
};
const C = S - 1, type = new Array(C * C);
for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) type[y * C + x] = cell(x, y);
const count = { L: 0, W: 0, B: 0 };
type.forEach((t) => count[t]++);
const piece = new Int32Array(C * C).fill(-1), pieces = { L: 0, W: 0 };
for (let start = 0; start < C * C; start++) {
  if (piece[start] >= 0 || type[start] === 'B') continue;
  const t = type[start], stack = [start]; piece[start] = start; pieces[t]++;
  while (stack.length) {
    const i = stack.pop(), x = i % C;
    for (const n of [x > 0 ? i - 1 : -1, x < C - 1 ? i + 1 : -1, i - C, i + C]) if (n >= 0 && n < C * C && piece[n] < 0 && type[n] === t) { piece[n] = start; stack.push(n); }
  }
}
console.log('cells', count, 'pieces', pieces);
if (count.B) throw new Error('blocked cells: ' + count.B);
if (pieces.L !== 1 + islands.length || pieces.W !== 1) throw new Error('land or sea falls apart');
const heightAt = (p) => h[Math.round(p.y) * S + Math.round(p.x)];
for (const s of spawns) for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
  if (heightAt({ x: s.x + dx, y: s.y + dy }) < 0.4) throw new Error('start spot too close to the water ' + JSON.stringify(s));
}
for (const a of SECTORS) if (heightAt(waterBot(a)) > -4) throw new Error('water bot not in deep water');

// --- terrain objects: groves on the borders of the sectors, loose clumps in the middle, some green on the target islands
const PLANTS = [317, 316, 314, 315, 324, 323, 319, 313], TREES = [310, 312, 311], ROCKS = [325, 326, 327];
const objects = [];
const put = (id, p, scale, gap) => {
  if (heightAt(p) < 0.6 || objects.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < Math.max(gap, o.gap))) return;
  objects.push({ id, x: p.x, y: p.y, scale, gap, turn: random() * Math.PI * 2 });
};
const pick = (list) => list[Math.floor(random() * list.length)];
const clump = (c, radius, n, trees) => {
  for (let i = 0; i < n; i++) {
    const a = random() * Math.PI * 2, r = Math.sqrt(random()) * radius, p = { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
    if (random() < trees) put(pick(TREES), p, 0.75 + random() * 0.35, 3); else put(pick(PLANTS), p, 0.65 + random() * 0.7, 1.3);
  }
};
for (const axis of SECTORS) {
  const border = axis + 30;
  for (let r = CAMP_R + 15; r < R - 12; r += 11) {
    if (Math.abs(r - (FIELD[0] - 5)) < 14) continue;                      // a gap to drive from one sector to the next
    // Winding and of uneven size, so the groves do not read as spokes
    clump(at(r + random() * 5, border + (4.5 * Math.sin(r / 23 + axis) + (random() - 0.5) * 5) * (R / 2) / r), 4 + random() * 6, 14 + random() * 36, 0.22);
  }
  put(pick(ROCKS), at(R - 64 + random() * 20, border), 0.9 + random() * 0.5, 6);
  const c = targetIsland(axis), away = polar(c.x, c.y).deg;
  for (const off of [-50, 0, 50]) {                                       // behind the landing beach
    const a = (away + off) * Math.PI / 180;
    clump({ x: c.x + 17 * Math.cos(a), y: c.y + 17 * Math.sin(a) }, 6, 24, 0.3);
  }
}
for (let i = 0; i < 50; i++) clump(at(Math.sqrt((i + random()) / 50) * (CAMP_R + 12), i * 137.5 + random() * 30), 4.5, 16, 0.25);
console.log('terrain objects', objects.length);

// --- files
const N = 160, T = S / N;
const raw = Buffer.alloc(S * S * 2);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const i = ((Math.floor(y / N) * T + Math.floor(x / N)) * N + (y % N)) * N + (x % N);
  raw.writeUInt16LE(Math.round((h[y * S + x] + 200) * 100), i * 2);
}
const heightMap = gzipSync(raw);
writeFileSync(out + '/planet1-island-heightmap.gz', heightMap);

const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], Math.max(0, Math.min(1, t))));
const picture = Buffer.alloc(S * S * 3);
for (let py = 0; py < S; py++) {
  const y = S - 1 - py;
  for (let x = 0; x < S; x++) {
    const g = (a, b) => h[Math.max(0, Math.min(S - 1, b)) * S + Math.max(0, Math.min(S - 1, a))], z = g(x, y);
    let c = z < 0 ? mix([70, 130, 200], [25, 55, 135], -z / 7) : z < 0.55 ? [205, 195, 150] : mix([128, 155, 82], [112, 134, 74], (z - 1.5) / 5);
    if (z >= 0) { const s = (g(x - 1, y) - g(x + 1, y)) + (g(x, y + 1) - g(x, y - 1)); c = c.map((v) => v * (1 - Math.max(-0.3, Math.min(0.3, s * 0.45)))); }
    for (let j = 0; j < 3; j++) picture[(py * S + x) * 3 + j] = Math.max(0, Math.min(255, Math.round(c[j])));
  }
}
const image = () => sharp(picture, { raw: { width: S, height: S, channels: 3 } });
const miniMap = await image().resize(2048, 2048, { kernel: 'lanczos3' }).jpeg({ quality: 85 }).toBuffer();
writeFileSync(out + '/planet1-island-minimap.jpg', miniMap);
const dots = objects.map((o) => `<circle cx="${o.x.toFixed(1)}" cy="${(S - o.y).toFixed(1)}" r="${ROCKS.includes(o.id) ? 4 : TREES.includes(o.id) ? 2.2 : 1}" fill="${ROCKS.includes(o.id) ? '#8a8278' : TREES.includes(o.id) ? '#3c6b2c' : '#527f38'}"/>`).join('');
await image().composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">${dots}</svg>`) }]).png().toFile(out + '/planet1-island-preview.png');

const columns = 'ambientA, ambientB, ambientG, ambientR, diffuseA, diffuseB, diffuseG, diffuseR, houseSpace, ' +
  'lightDirectionX, lightDirectionY, lightDirectionZ, shadowAlpha, startRazarion, groundConfig_id, startBaseItemType_id, waterConfig_id, maxRazarion';
const HOUSE_SPACE = '15';                                                   // 20 before: factory to 9 vipers and dockyard are 15, so level 11 needs the House of level 10
const f = (v) => v.toFixed(3);
writeFileSync(out + '/planet1-island.sql', [
  `-- Planet 1 as one round island, generated by razarion-ai-content/scripts/planet1-island.mjs. Creates planet ${PLANET}.`,
  `-- Undo: DELETE FROM TERRAIN_OBJECT_POSITION WHERE planet = ${PLANET}; DELETE FROM PLANET_LIMITATION WHERE PlanetEntity_id = ${PLANET};`,
  `-- DELETE FROM PLANET WHERE id = ${PLANET};`,
  'START TRANSACTION;',
  `INSERT INTO PLANET (id, internalName, width, height, pvp, ${columns})`,
  `SELECT ${PLANET}, 'Genesis', ${S}, ${S}, b'0', ${columns.replace('houseSpace', HOUSE_SPACE)} FROM PLANET WHERE id = ${SOURCE};`,
  'INSERT INTO PLANET_LIMITATION (PlanetEntity_id, itemTypeLimitation, baseItemTypeEntityId)',
  `SELECT ${PLANET}, itemTypeLimitation, baseItemTypeEntityId FROM PLANET_LIMITATION WHERE PlanetEntity_id = ${SOURCE};`,
  'INSERT INTO TERRAIN_OBJECT_POSITION (x, y, terrainObjectEntity_id, planet, rotationX, rotationY, rotationZ, scaleX, scaleY, scaleZ) VALUES',
  objects.map((o) => `(${f(o.x)},${f(o.y)},${o.id},${PLANET},0,0,${f(o.turn)},${f(o.scale)},${f(o.scale)},${f(o.scale)})`).join(',\n') + ';',
  `UPDATE PLANET SET compressedHeightMap = 0x${heightMap.toString('hex')}, heightMapDigest = NULL,`,
  `  miniMapImage = 0x${miniMap.toString('hex')}, miniMapDigest = NULL WHERE id = ${PLANET};`,
  'COMMIT;', ''].join('\n'));

writeFileSync(out + '/planet1-island-switch.sql', [
  '-- Generated by razarion-ai-content/scripts/planet1-island.mjs, after planet1-island.sql. Then planet1-island-config.mjs.',
  'START TRANSACTION;',
  `UPDATE SERVER_GAME_ENGINE_CONFIG SET planetEntity_id = ${PLANET} WHERE id = 3;`,
  `UPDATE GAME_UI_CONTEXT SET planetEntity_id = ${PLANET} WHERE planetEntity_id = ${SOURCE};`,
  '-- The water comes last: dockyard (11) from level 10, hydra (12) and transporter (18) from level 11',
  'DELETE ll FROM LEVEL_LIMITATION ll JOIN LEVEL l ON l.id = ll.LevelEntity_id WHERE (l.number < 10 AND ll.baseItemTypeEntityId = 11) OR (l.number < 11 AND ll.baseItemTypeEntityId IN (12, 18));',
  '-- Unlocks: three vipers (2) from level 8, the House (4) from level 10',
  'UPDATE LEVEL_UNLOCK SET level = (SELECT id FROM LEVEL WHERE number = 8) WHERE id = 2 AND baseItemType_id = 3;',
  'UPDATE LEVEL_UNLOCK SET level = (SELECT id FROM LEVEL WHERE number = 10) WHERE id = 4 AND baseItemType_id = 23;',
  '-- Razarion and box regions whose place planet 2 (config 4) shares since the split: the editor could not delete them',
  ...['SERVER_RESOURCE_REGION_CONFIG', 'SERVER_BOX_REGION_CONFIG'].map((t) => `DELETE a FROM ${t} a JOIN ${t} b ON b.region_id = a.region_id AND b.serverGameEngineId = 4 WHERE a.serverGameEngineId = 3;`),
  '-- Quests move to the levels of the new order. The rows of the dropped ones (488, 395, 489, 396, 490) stay, players have passed them.',
  '-- Only the entries: the editor would delete and re-create a quest that changes its level.',
  'UPDATE RAZARION_USER SET activeQuest_id = NULL WHERE activeQuest_id IN (SELECT e.quest_id FROM SERVER_LEVEL_QUEST_ENTRY e JOIN SERVER_LEVEL_QUEST s ON s.id = e.serverLevelQuest JOIN LEVEL l ON l.id = s.minimalLevel_id WHERE s.serverGameEngineConfig = 3 AND l.number BETWEEN 6 AND 11);',
  'DELETE e FROM SERVER_LEVEL_QUEST_ENTRY e JOIN SERVER_LEVEL_QUEST s ON s.id = e.serverLevelQuest WHERE s.serverGameEngineConfig = 3 AND e.quest_id IN (488, 395, 489, 396, 490);',
  ...Object.entries({ 6: [402, 400], 7: [403], 8: [404, 405, 419], 9: [412, 413], 10: [386], 11: [387, 388, 389, 485, 486, 392] }).flatMap(([level, ids]) => ids.map((id, i) =>
    `UPDATE SERVER_LEVEL_QUEST_ENTRY SET orderColumn = ${i}, serverLevelQuest = (SELECT s.id FROM SERVER_LEVEL_QUEST s JOIN LEVEL l ON l.id = s.minimalLevel_id WHERE s.serverGameEngineConfig = 3 AND l.number = ${level}) WHERE quest_id = ${id};`)),
  'COMMIT;', ''].join('\n'));
console.log('height', h.reduce((a, b) => Math.min(a, b)).toFixed(1), h.reduce((a, b) => Math.max(a, b)).toFixed(1), 'height map', heightMap.length, 'bytes, start spots', spawns.length);
