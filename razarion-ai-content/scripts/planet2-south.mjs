// The south of planet 2 (docs/game-design/planet-split.md §8), 2026-12-27: the noob island of planet 117 becomes
// the landing coast of the PvP planet - every player arriving on L12 starts there, on one of three landing fields
// of start pads, and two land bridges over the strait take the flow north to the camps of L12 and L13. Between
// the bridges the strait opens into a lake for a water quest; left and right of them it shrinks to a pond.
// Changes nothing itself: reads from a running server, writes files.
//
//   node planet2-south.mjs --server http://127.0.0.1:8082/planet2 --planet 118 --config 4 --level 281 \
//        --objects objects.tsv --out <dir>
//
//   --server   the server of the planet (height map and minimap are read from it)
//   --planet   the planet id, --config its server game engine config, --level the level id of L12
//   --base     optional: the height map to start from (file, .gz or raw), e.g. 117's untouched one
//   --objects  SELECT id, x, y FROM TERRAIN_OBJECT_POSITION WHERE planet = <planet> AND x < 1280 AND y < 340 (mariadb -N)
//   --out      directory for
//                planet2-heightmap.gz  POST /rest/editor/planeteditor/updateCompressedHeightMap/{planet}
//                planet2-minimap.jpg   PUT  /rest/editor/planeteditor/updateMiniMapImage/{planet} as data url
//                planet2-south.sql     landing coast start region with its pads, resource band, objects out of the way
//                planet2-preview.png   the south, north up, with pads and bridges
// The SQL replaces what an earlier run made (by internal name), so it can run again.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import sharp from 'sharp';

const arg = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const server = arg('--server', 'http://127.0.0.1:8082/planet2');
const planet = +arg('--planet', 118), config = +arg('--config', 4), level = +arg('--level', 281);
const out = arg('--out', '.');
mkdirSync(out, { recursive: true });

const N = 160;
const index = (tiles, x, y) => ((Math.floor(y / N) * tiles + Math.floor(x / N)) * N + (y % N)) * N + (x % N);
const fetchBytes = async (url) => {
  const response = await fetch(server + url);
  if (!response.ok) throw new Error(url + ': ' + response.status);
  return Buffer.from(await response.arrayBuffer());
};
// The height map to start from: by default the planet's own; --base takes a file instead (the untouched 117,
// .gz or raw) so that a second run starts from the same ground and not from its own result.
let raw = arg('--base') ? readFileSync(arg('--base')) : await fetchBytes('/rest/terrainHeightMap/' + planet);
if (raw[0] === 0x1f && raw[1] === 0x8b) raw = gunzipSync(raw);
const T = Math.round(Math.sqrt(raw.length / 2) / N), SIZE = T * N;
const before = Buffer.from(raw);
const heightIn = (buffer, x, y) => buffer.readUInt16LE(index(T, x, y) * 2) * 0.01 - 200;
const get = (x, y) => raw.readUInt16LE(index(T, x, y) * 2) * 0.01 - 200;
const set = (x, y, v) => raw.writeUInt16LE(Math.max(0, Math.min(65535, Math.round((v + 200) * 100))), index(T, x, y) * 2);

// --- the landing coast: the old noob island, x 0-1260, y 0-~165, flat at about 1 m
const COAST = { x1: 0, x2: 1260, y1: 0, y2: 165 };
// Three landing fields of 2 x 3 pads (25 m, ServerTerrainShapeService.START_PAD_SIZE) - spread along the
// coast so arrivals do not all sit on one spot.
const FIELDS = [210, 640, 1070], ROWS = [55, 95], COLUMN = 35;
const spawns = FIELDS.flatMap(cx => ROWS.flatMap(y => [-COLUMN, 0, COLUMN].map(dx => [cx + dx, y])));

// --- two land bridges over the strait (5 m deep, y ~165-295), slightly winding, eased into the water
const BRIDGES = [{ x: 330, w: 90 }, { x: 930, w: 90 }], BRIDGE_Y = [130, 330], BRIDGE_EDGE = 25, BRIDGE_HEIGHT = 0.7;
const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const bridgeAxis = (b, y) => b.x + 12 * Math.sin(y / 40);
const onBridge = (b, x, y, margin = 0) => y > BRIDGE_Y[0] && y < BRIDGE_Y[1] && Math.abs(x - bridgeAxis(b, y)) < b.w / 2 + margin;
const changed = new Set();
for (let y = BRIDGE_Y[0]; y < BRIDGE_Y[1]; y++) for (const b of BRIDGES) {
  const ax = bridgeAxis(b, y);
  for (let x = Math.floor(ax - b.w / 2 - BRIDGE_EDGE); x <= Math.ceil(ax + b.w / 2 + BRIDGE_EDGE); x++) {
    const t = smooth((b.w / 2 + BRIDGE_EDGE - Math.abs(x - ax)) / BRIDGE_EDGE);
    const v = get(x, y);
    if (t <= 0 || v >= BRIDGE_HEIGHT) continue;
    set(x, y, v * (1 - t) + BRIDGE_HEIGHT * t);
    changed.add(y * SIZE + x);
  }
}
console.log('bridge nodes raised', changed.size);

// --- the strait between the bridges opens north into a lake (room for a water quest); the water left and
// right of the bridges shrinks to a pond each. Heights are targets, so a second run changes nothing more.
const LAKE = { cx: 630, cy: 300, rx: 230, ry: 95, depth: 5 };   // takes in the strait's north bank too
const PONDS = [{ cx: 140, cy: 230, rx: 95, ry: 42, depth: 3 }, { cx: 1110, cy: 230, rx: 90, ry: 42, depth: 3 }];
const SIDE_EAST_END = 1240;   // east of it the sea of the planet's edge stays
// The filled water ends a little above the beach, as low as the land north of the strait (~0.5 m), so
// no step where the filling ends; towards the edge sea it eases back to the old height.
const LAND_HEIGHT = 0.7, SHORE = 0.5, EAST_EASE = 50;
const ellipse = (e, x, y) => Math.hypot((x - e.cx) / e.rx, (y - e.cy) / e.ry) + 0.04 * Math.sin(x / 23) * Math.sin(y / 19);
const put = (x, y, v) => { if (Math.abs(v - get(x, y)) > 0.005) { set(x, y, v); changed.add(y * SIZE + x); } };
for (let y = BRIDGE_Y[0]; y < BRIDGE_Y[1] + 120; y++) for (let x = 0; x < SIDE_EAST_END; x++) {
  const west = bridgeAxis(BRIDGES[0], y) - BRIDGES[0].w / 2, east = bridgeAxis(BRIDGES[1], y) + BRIDGES[1].w / 2;
  const v = get(x, y);
  if ((x < west || x > east) && y < BRIDGE_Y[1]) {
    const pond = PONDS.find(p => ellipse(p, x, y) < 1.35);
    if (pond) {
      const e = ellipse(pond, x, y);
      put(x, y, e < 1 ? -0.3 - pond.depth * smooth((1 - e) / 0.5) : v < LAND_HEIGHT ? SHORE + (LAND_HEIGHT - SHORE) * smooth((e - 1) / 0.35) : v);
    } else if (v < LAND_HEIGHT) {
      const t = smooth((SIDE_EAST_END - x) / EAST_EASE);
      put(x, y, v + (LAND_HEIGHT - v) * t);
    }
  }
  const e = ellipse(LAKE, x, y);
  if (e < 1) put(x, y, Math.min(v, -0.3 - LAKE.depth * smooth((1 - e) / 0.4)));
  else if (e < 1.3 && v > SHORE) put(x, y, v + (SHORE - v) * smooth((1.3 - e) / 0.3));
}
// The east pond gets a channel to the sea at the planet's edge
const CHANNEL = { x1: 1110, x2: 1275, y: 232, half: 20, depth: 3 };
for (let x = CHANNEL.x1; x < CHANNEL.x2; x++) for (let y = CHANNEL.y - 60; y < CHANNEL.y + 60; y++) {
  const e = Math.abs(y - CHANNEL.y - 6 * Math.sin(x / 15)) / CHANNEL.half;
  const v = get(x, y);
  if (e < 1) put(x, y, Math.min(v, -0.3 - CHANNEL.depth * smooth((1 - e) / 0.5)));
  else if (e < 1.5 && v > SHORE) put(x, y, v + (SHORE - v) * smooth((1.5 - e) / 0.5));
}
writeFileSync(out + '/planet2-heightmap.gz', gzipSync(raw));
console.log('nodes changed', changed.size);

// --- minimap: the planet's own, what changed painted in
const mm = await fetchBytes('/rest/image/minimap/' + planet);
const meta = await sharp(mm).metadata();
const img = await sharp(mm).removeAlpha().raw().toBuffer();
const scale = meta.width / SIZE;
for (const key of changed) {
  const x = key % SIZE, y = Math.floor(key / SIZE), v = get(x, y);
  const px = Math.floor(x * scale), py = meta.height - 1 - Math.floor(y * scale);
  const c = v < 0 ? [70, 130, 200] : v < 0.4 ? [205, 195, 150] : [128, 155, 82];
  const i = (py * meta.width + px) * 3;
  img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2];
}
await sharp(img, { raw: { width: meta.width, height: meta.height, channels: 3 } }).jpeg({ quality: 85 }).toFile(out + '/planet2-minimap.jpg');

// --- terrain objects out of the way: on a pad (and a margin for the base), on a bridge, or now under water
const PAD_CLEAR = 16;
const remove = [];
for (const line of readFileSync(arg('--objects'), 'utf8').trim().split('\n')) {
  const [id, xs, ys] = line.split('\t'), x = +xs, y = +ys;
  if (spawns.some(([sx, sy]) => Math.abs(x - sx) < PAD_CLEAR && Math.abs(y - sy) < PAD_CLEAR)
    || BRIDGES.some(b => onBridge(b, x, y, BRIDGE_EDGE))
    || (heightIn(before, Math.floor(x), Math.floor(y)) > 0.3 && get(Math.floor(x), Math.floor(y)) < 0.3)) remove.push(id);
}
console.log('terrain objects removed', remove.length);

// --- SQL
const NAME = 'Planet 2 landing coast';
const poly = (owner, points) => points.map(([x, y], i) => `(${owner}, ${x}, ${y}, ${i})`).join(', ');
const coastPolygon = [[COAST.x1, COAST.y1], [COAST.x2, COAST.y1], [COAST.x2, COAST.y2], [COAST.x1, COAST.y2]];
const bandPolygon = [[30, 20], [1230, 20], [1230, 145], [30, 145]];
const sql = `-- Generated by razarion-ai-content/scripts/planet2-south.mjs: the landing coast of planet ${planet} (config ${config}).
${remove.length ? `DELETE FROM TERRAIN_OBJECT_POSITION WHERE planet = ${planet} AND id IN (${remove.join(',')});` : ''}

-- An earlier run
DELETE sp FROM SERVER_START_REGION_SPAWN_POSITION sp JOIN SERVER_START_REGION_CONFIG s ON s.id = sp.OWNER_ID WHERE s.serverGameEngineId = ${config} AND s.internalName = '${NAME}';
DELETE FROM SERVER_START_REGION_CONFIG WHERE serverGameEngineId = ${config} AND internalName = '${NAME}';
DELETE FROM SERVER_RESOURCE_REGION_CONFIG WHERE serverGameEngineId = ${config} AND internalName = '${NAME}';

-- The noob island's crystal cells and the L12 start in region 1 give way to the coast
DELETE FROM SERVER_RESOURCE_REGION_CONFIG WHERE serverGameEngineId = ${config} AND internalName LIKE 'Phase 1 cell %';
DELETE sp FROM SERVER_START_REGION_SPAWN_POSITION sp JOIN SERVER_START_REGION_CONFIG s ON s.id = sp.OWNER_ID WHERE s.serverGameEngineId = ${config} AND s.minimalLevel_id = ${level};
DELETE FROM SERVER_START_REGION_CONFIG WHERE serverGameEngineId = ${config} AND minimalLevel_id = ${level};

-- Start region with the pads of the three landing fields (the pads are drawn from the spawn positions)
INSERT INTO PLACE_CONFIG (internalName) VALUES ('${NAME} start');
SET @start = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn) VALUES ${poly('@start', coastPolygon)};
INSERT INTO SERVER_START_REGION_CONFIG (internalName, minimalLevel_id, serverGameEngineId, startRegion_id, findFreePosition, positionMaxItems, positionRadius)
VALUES ('${NAME}', ${level}, ${config}, @start, b'0', 2, 12);
SET @region = LAST_INSERT_ID();
INSERT INTO SERVER_START_REGION_SPAWN_POSITION (OWNER_ID, x, y, orderColumn) VALUES ${poly('@region', spawns)};

-- Crystals along the coast, in place of the four cells
INSERT INTO PLACE_CONFIG (internalName) VALUES ('${NAME} crystals');
SET @band = LAST_INSERT_ID();
INSERT INTO PLACE_CONFIG_POSITION_POLYGON (OWNER_ID, x, y, orderColumn) VALUES ${poly('@band', bandPolygon)};
INSERT INTO SERVER_RESOURCE_REGION_CONFIG (count, internalName, minDistanceToItems, region_id, resourceItemType_id, serverGameEngineId, evenlyDistributed)
VALUES (30, '${NAME}', 3, @band, 2, ${config}, b'1');
`;
writeFileSync(out + '/planet2-south.sql', sql);

// --- preview of the south, north up
const W = 1280, H = 480, preview = Buffer.alloc(W * H * 3);
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const stops = (v, s) => { for (let i = 1; i < s.length; i++) if (v <= s[i][0]) return lerp(s[i - 1][1], s[i][1], (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0])); return s.at(-1)[1]; };
const WATER = [[-30, [22, 58, 110]], [-8, [34, 90, 150]], [-1.5, [60, 130, 185]], [0, [90, 160, 200]]];
const LAND = [[0, [222, 205, 160]], [0.25, [205, 195, 140]], [0.6, [140, 168, 90]], [8, [125, 160, 82]], [20, [105, 140, 72]], [40, [130, 115, 95]], [70, [170, 165, 160]]];
const g = (x, y) => get(Math.max(0, Math.min(SIZE - 1, x)), Math.max(0, Math.min(SIZE - 1, y)));
for (let py = 0; py < H; py++) {
  const y = H - 1 - py;
  for (let x = 0; x < W; x++) {
    const z = g(x, y), nx = -(g(x + 1, y) - g(x - 1, y)) / 2, ny = -(g(x, y + 1) - g(x, y - 1)) / 2;
    const shade = Math.max(0, (nx * -0.6 + ny * 0.6 + 0.55) / (Math.hypot(nx, ny, 1) * Math.hypot(0.6, 0.6, 0.55)));
    const c = z < 0 ? stops(z, WATER) : stops(z, LAND), k = z < 0 ? 0.85 + 0.15 * shade / 0.54 : 0.55 + 0.45 * shade / 0.54;
    for (let j = 0; j < 3; j++) preview[(py * W + x) * 3 + j] = Math.min(255, c[j] * k);
  }
}
const pads = spawns.map(([x, y]) => `<rect x="${x - 12.5}" y="${H - y - 12.5}" width="25" height="25" fill="#555" fill-opacity="0.8" stroke="#ffd24a" stroke-width="1.5"/>`).join('');
await sharp(preview, { raw: { width: W, height: H, channels: 3 } })
  .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${pads}</svg>`) }])
  .png().toFile(out + '/planet2-preview.png');
