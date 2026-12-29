// The bots, boxes, quests, start regions and Razarion fields of the round island (layout in planet1-island-layout.mjs),
// 2026-12-29, draft. Turns the content of today's planet 1 (server game engine config 3) into the island's.
//
//   node planet1-island-config.mjs            # dry run: writes the payloads to %TEMP%/planet1-island-config/, posts nothing
//   node planet1-island-config.mjs --apply    # posts them to RAZARION_BASE_URL (default http://127.0.0.1:8090)
//
// Before: planet1-island.sql and planet1-island-switch.sql (planet1-island.mjs), and the server running on them.
// After: restart the server or the planet. RAZARION_BASE_URL / RAZARION_ADMIN / RAZARION_PASSWORD as in noob-band-config.mjs.
//
// - Bots keep their ids where there was one, so quests that name a bot (403 Spire, 412 Uplink) stay as they are.
// - Quests keep their ids. New are only "unlock the House" and "build a House", which level 14 of planet 2 has as well, and two harvest quests.
// - Running it again gives the same result: everything is written from the templates, nothing is moved relative to
//   where it stands.
// - --only botConfig (or another payload) applies just that one, for a change after the island went live.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CAMP_R, EXTRACTOR_RING, FIELD, HALF_SECTOR, R, SECTORS, TESLA_R, arc, disc, dockyardZone, landingZone, spawns, targetLand, waterBotFrame, WATER_BOT } from './planet1-island-layout.mjs';

const BASE_URL = process.env.RAZARION_BASE_URL || 'http://127.0.0.1:8090';
const APPLY = process.argv.includes('--apply');
const ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const OUT_DIR = join(tmpdir(), 'planet1-island-config');
const SGE_ID = 3;

const auth = await fetch(BASE_URL + '/rest/user/auth', { method: 'POST',
  headers: { Authorization: 'Basic ' + Buffer.from(`${process.env.RAZARION_ADMIN || 'admin@admin.com'}:${process.env.RAZARION_PASSWORD || '1234'}`).toString('base64') } });
if (!auth.ok) throw new Error('auth ' + auth.status);
const headers = { Authorization: 'Bearer ' + (await auth.text()).trim(), 'Content-Type': 'application/json' };
const read = async () => { const r = await fetch(`${BASE_URL}/rest/editor/server-game-engine/read/${SGE_ID}`, { headers }); if (!r.ok) throw new Error('read ' + r.status); return r.json(); };
const sge = await read();
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, 'before.json'), JSON.stringify(sge, null, 1));

const clone = (o) => JSON.parse(JSON.stringify(o));
const place = (corners) => ({ polygon2D: { corners }, position: null, radius: null });
// Polygons are stored by their corners only; the lines are derived again on read
const stripLines = (o) => { if (o && typeof o === 'object') { if (o.polygon2D) delete o.polygon2D.lines; Object.values(o).forEach(stripLines); } return o; };

// --- bots
const named = (re) => stripLines(clone(sge.botConfigs.filter((b) => re.test(b.internalName)).sort((a, b) => a.id - b.id)));
const waters = named(/^\(Bot1\) Water/), extractors = named(/^\(Bot1\) Extractor/), garrisons = named(/^\(Bot1\) Garrison/);
const [uplinks] = named(/Uplink camps/), [spires] = named(/Spire camps/);
if (!waters.length || !extractors.length || !garrisons.length || !uplinks || !spires) throw new Error('bot templates not found');
const copyFor = (list, i, internalName) => ({ ...clone(list[0]), id: list[i]?.id ?? null, internalName });
const bots = [];
SECTORS.forEach((axis, i) => {
  // Extractors behind the Razarion, 3 per sector (level 2)
  bots.push({ ...copyFor(extractors, i, `(Bot1) Extractor sector ${i + 1}`), campCount: 3, campRegion: place(arc(...EXTRACTOR_RING, axis - HALF_SECTOR, axis + HALF_SECTOR)) });
  // Teslas (level 5): 2, so the next player does not wait for the one just shot
  bots.push({ ...copyFor(garrisons, i, `(Bot1) Garrison sector ${i + 1}`), campCount: 2, campRegion: place(arc(TESLA_R - 12, TESLA_R + 8, axis - HALF_SECTOR, axis + HALF_SECTOR)) });
  // The water bot: units and values from the template, where everything stands from the layout
  const w = copyFor(waters, i, `(Bot1) Water ${i + 1}`), at = waterBotFrame(axis);
  const area = ([u0, u1, v0, v1]) => place([[u0, v1], [u1, v1], [u1, v0], [u0, v0]].map(at));
  w.groundBoxPositions = WATER_BOT.plates.map(at);
  w.realm = area(WATER_BOT.realm);
  for (const state of w.botEnragementStateConfigs) {
    const next = {};
    for (const item of state.botItems) {
      const spots = WATER_BOT.items[item.baseItemTypeId], n = next[item.baseItemTypeId] = (next[item.baseItemTypeId] ?? -1) + 1;
      if (!spots?.[n]) throw new Error(`water bot: no spot for item type ${item.baseItemTypeId} number ${n + 1}`);
      const key = item.spreadPlace ? 'spreadPlace' : 'place';
      item[key] = spots[n].length === 4 ? area(spots[n]) : { polygon2D: null, position: at(spots[n]), radius: item[key].radius };
    }
  }
  bots.push(w);
});
// The camps of level 7 and 9 in the middle: the Spires around, the Uplinks inside, not quite in the centre
bots.push({ ...spires, campCount: 5, campRegion: place(arc(115, CAMP_R - 5, 2, 360, 6)) });
bots.push({ ...uplinks, campCount: 3, campRegion: place(arc(30, 80, 2, 360, 10)) });

// --- start regions: 121 the whole island; 122 was the landing coast of level 9, which is gone, so it is the same
const region = place(disc(R + 15));
const first = sge.startRegionConfigs.find((s) => s.id === 121);
if (!first) throw new Error('start region 121');
const startRegions = sge.startRegionConfigs.map((s) => ({ ...stripLines(clone(s)), region: clone(region), spawnPositions: spawns.map((p) => ({ x: +p.x.toFixed(2), y: +p.y.toFixed(2) })),
  findFreePosition: true, positionRadius: first.positionRadius, positionMaxItems: first.positionMaxItems, noBaseViewPosition: null }));

// --- Razarion and boxes
const field = stripLines(clone(sge.resourceRegionConfigs[0]));
const resourceRegions = SECTORS.map((axis, i) => ({ ...clone(field), id: null, internalName: `Island field ${i + 1}`, count: 8, minDistanceToItems: 3, evenlyDistributed: true,
  region: place(arc(...FIELD, axis - HALF_SECTOR + 2, axis + HALF_SECTOR - 2)) }));
// Levels 8 and 9 pick up one box each: 6 on the camps' ground. A box lies 5 minutes, half of them drop every 2.5:
// six at a time all vanished at once and lay somewhere else (playtest 2026-12-29)
const boxRegions = [{ id: null, internalName: 'Island boxes', boxItemTypeId: 2, count: 3, minDistanceToItems: 1, minInterval: 150, maxInterval: 150, region: place(disc(CAMP_R + 10, 40)) }];

// --- quests: the water comes last (levels 10 and 11). XP of a level = xp2LevelUp
const groups = stripLines(clone(sge.serverLevelQuestConfigs)), all = new Map(groups.flatMap((g) => g.questConfigs).map((q) => [q.id, q]));
const quest = (id, xp, change = {}) => { const q = all.get(id); if (!q) throw new Error('quest ' + id); const c = { ...clone(q), xp, ...change.quest };
  if (change.comparison) c.conditionConfig.comparisonConfig = { ...c.conditionConfig.comparisonConfig, ...change.comparison };
  if (change.trigger) c.conditionConfig.conditionTrigger = change.trigger; return c; };
const created = (typeId, count) => ({ typeCount: { [typeId]: count }, includeExisting: true });
/** A quest of its own, made like an existing one. Found again by its name on a second run. */
const added = (name, likeId, xp, change = {}) => { const had = [...all.values()].find((q) => q.internalName === name);
  const q = quest(likeId, xp, change); return { ...q, id: had?.id ?? 0, internalName: name, crystal: 0, razarion: 0 }; };
/** The tip asks for "All" before the attack, as at the Tesla of quest 379. */
const groupTip = (q) => ({ ...q, tipConfig: { ...q.tipConfig, group: true } });
/** A short harvest that pays more than it brings in, before something expensive. */
const harvest = (name, xp) => ({ ...added(name, 402, xp, { comparison: { count: 8 } }), razarion: 50 });
const QUESTS = {
  274: [quest(402, 20, { comparison: { count: 3 } }), quest(400, 20, { trigger: 'SYNC_ITEM_CREATED', comparison: { ...created(3, 6), startRegionId: null } })],       // L6
  275: [groupTip(quest(403, 40))],                                                                                                    // L7 Spire, all Vipers at once
  276: [quest(404, 15), quest(405, 15),                                                                                               // L8 box, +3 Vipers
    // Pays for the 9 Vipers: the Spires had shot 16 of 21, and the player stood there without Razarion (playtest 2026-12-29)
    harvest('Island harvest for the Vipers', 15), quest(419, 15)],
  277: [groupTip(quest(412, 40)), quest(413, 40)],                                                                                    // L9 Uplink camp (all Vipers at once), box
  279: [added('Island unlock House', 405, 15), added('Island build House', 361, 25, { comparison: created(23, 1) }),                  // L10
    // House and Dockyard cost 35 each: the harbour stood unfinished with 1 Razarion left (same playtest)
    harvest('Island harvest for the Dockyard', 20), quest(386, 40, { comparison: { placeConfig: place(dockyardZone()) } })],
  280: [quest(387, 15), quest(388, 35), quest(389, 15), quest(485, 10),                                                               // L11
    quest(486, 15, { comparison: { placeConfig: place(landingZone()) } }),
    quest(392, 30, { quest: { crystal: 1 }, comparison: { placeConfig: place(targetLand()) } })],
};
const quests = groups.map((g) => QUESTS[g.minimalLevelId] ? { ...g, questConfigs: QUESTS[g.minimalLevelId] } : g);
for (const id of Object.keys(QUESTS)) if (!groups.some((g) => g.minimalLevelId === +id)) throw new Error('no quest group for level ' + id);

const payloads = { serverLevelQuestConfig: quests, botConfig: bots, startRegionConfig: startRegions, resourceRegionConfig: resourceRegions, boxRegionConfig: boxRegions };
for (const [k, v] of Object.entries(payloads)) writeFileSync(join(OUT_DIR, k + '.json'), JSON.stringify(v, null, 1));
console.log(`${bots.length} bots, ${quests.reduce((n, g) => n + g.questConfigs.length, 0)} quests, payloads in ${OUT_DIR}`);
if (ONLY && !payloads[ONLY]) throw new Error('--only is one of ' + Object.keys(payloads).join(', '));
if (APPLY) for (const [k, v] of Object.entries(payloads).filter(([k]) => !ONLY || k === ONLY)) {
  const r = await fetch(`${BASE_URL}/rest/editor/server-game-engine/update/${k}/${SGE_ID}`, { method: 'POST', headers, body: JSON.stringify(v) });
  console.log(k, r.status, r.ok ? '' : (await r.text()).slice(0, 400));
  if (!r.ok) throw new Error('update ' + k);
}
