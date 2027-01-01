# Planet Split: PvE Planet 1, PvP Planet 2 (Concept)

> **Names since 2026-12-29:** planet 1 is **Genesis** (planet 120, the round island, L1 to L11), planet 2 is **Nemesis** (planet 117, PvP from L12). Players see `PLANET.internalName`; the texts of the change name the planets too (planet-change.component.html, ChatService, community-ticker-text.ts).

> **Status: live on PROD since 2026-12-28** (§10). Started as a concept on 2026-12-27; the sections up to §9 keep the decisions and the way there. Open points are listed at the end and are deliberately left open.

## 1. Why

L14–L16 feel like a dead end: the quests repeat the same verbs (build, kill, unlock, box, harvest) and the bots are predictable. The predecessor *controltheland* was all PvP (plus tutorials), and players loved scrapping other players' bases — but they left when their own base was scrapped, which happened often. That is why Razarion became PvE (`Character.isEnemy`: a human is never the enemy of a human).

The idea: keep the learning part PvE, and move the players who know the game onto a PvP planet.

This pulls forward what [`progression.md`](progression.md) §6 plans for Phase 4 ("Alliance Warzone", L25+, guilds and PvP) to L12, on a planet of its own.

## 2. Decisions so far

- **Cut at L12.** Planet 1 = PvE, L1–L11. Planet 2 = PvP, from L12. By L12 the player knows fighting, building, harvesting, water, transporter, boxes and unlocks. Being scrapped may happen on planet 2.
- **Planet 2 needs no registration.** A guest can fly to planet 2 and fight there.
- **Guilds only for registered players.**
- **"Save your progress" is not on planet 1.** On planet 2 it comes once quest 492, the last of L13, is passed (until 2027-01-01 at the start of L13, over the unlock quest 417: 6 of 28 players stopped there). Whether a better place exists is open (§7).
- **Protection rules and guild costs come later** (§7). They are not part of the first steps.
- **Two pods** (2026-12-27, after the prototype §8): one server per planet, planet 2 under `/planet2`.
- **Region 1 twice is accepted** for the first version (§4 option a).
- **Planet 1's north is sea**: coast in the north, the departure place at the shore.

## 3. Facts (code and PROD, 2026-12-27)

**One planet per server.** The game engine is a set of Spring singletons: one JVM runs exactly one planet. `ServerGameEngineService.serverGameEngineConfigEntity()` takes the first (and only) `SERVER_GAME_ENGINE_CONFIG` row (id 3, planet 117). Planet 2 therefore means a **second server pod** — or a large rework of the engine into several planet instances in one JVM, as the predecessor had (`PlanetSystemService`).

**Remains of multi-planet support.** `GAME_UI_CONTEXT` maps a minimal level to a planet (one row today: id 91, mode SLAVE, from level 272 = L1, planet 117). `TERRAIN_OBJECT_POSITION.planet` and `PLANET_LIMITATION` are per planet. These are a starting point for the level → planet choice.

**Planet 117** is 5120 × 5120 m, but only ~2240 × 2160 m are played (Phase 3/4 are design only). The compressed heightmap is 3.7 MB, there are 20 222 terrain objects. Tiles are 160 m, so a planet's size is a multiple of 160 m.

**PvE rule.** `Character.isEnemy` (razarion-share) makes humans never enemies of humans. PvP needs this to depend on the planet (and later on the guild).

**Players (PROD dump 2026-12-27):** about 1 900 accounts on L1–L11 (mostly abandoned guests) and about 210 on L12+ (43 of them registered). Since 2026-12-13 about 85 players a week reach L12, 45 L14 and 10 L16. Players online at the same time are few — planet 2 needs bots as a base load, and any PvP quest needs a fallback when nobody is online.

**Cost.** A second server pod like today's (750m CPU, 3 GiB) costs about +29 CHF a month (+40 % on ~70 CHF); with a small planet 2 GiB may do, about +20 CHF.

## 4. Which planet is new

**Proposal: planet 2 is today's planet 117; planet 1 is a new small planet cut from 117's south.**

- Everything from L12 on (Uplink camps of L12, Badger, lake, island, east) and every player on L12+ stays on 117: no migration for advanced players, no content to rebuild.
- New players start on the small planet: much less heightmap and terrain to load, so a faster start — where the funnel loses the most players today.

![Planet 1 cut](assets/planet1-cut.webp)

*PROD terrain 2026-12-27, x 0–1600, y 0–1400 (Y up). Red: quest targets L1–L11, violet: L12–L13. Dashed: start regions 121 (noob band) and 122 (Phase 2 region 1). White: planet 1 (1280 × 1280); cyan: where the L1–L11 content ends (y 800).*

All L1–L11 content lies in x 0–1260, y 0–~600: the noob band with its four cells and water bots, the strait, and in region 1 the L10 Spire camps (y 410–480), the Uplink camps (y 480–570), the L11 box region and resource region 299. The Badger camps (L13) start at y 660.

| Size | Tiles | Terrain objects (copied from 117) | Heightmap (vs 117) | Contains |
|---|---|---|---|---|
| 1280 × 800 | 8 × 5 | 7 203 | 1/26 | all of L1–L11, the north edge runs through land |
| **1280 × 1280** | 8 × 8 | 9 830 | 1/16 | all of L1–L11 plus 480 m in the north |

**Decision: 1280 × 1280, square.** The engine copes with a planet that is not square (heightmap, pathing and terrain count tiles in x and y separately; radar and minimap scale with `min(width/x, height/y)`), but a flat planet leaves empty strips in the square overview of the radar. The square planet also gives:

- **A natural border.** At 800 m the north edge would cut through land.
- **A place for the departure.** The end of L11, the flight to planet 2, gets a place of its own in the north — the "epic" moment of the change.
- **Room** if planet 1 later needs one more step.

**The north (y ~800–1280) is shaped anew, not copied.** A plain copy of 117 would bring the south of the lake with the Water fronts (L14). Region 1 keeps its terrain up to the Badger area (whose camps are not on planet 1); north of it come the border (sea or mountains) and the departure place. Its look is open (§7).

**What the cut means for planet 2.** Region 1 of 117 (y 300–~900) then exists twice: once on planet 1 for L9–L11, once on 117 where L12 (Kill 6 at the Uplink/Spire camps) and L13 (Badger) are played. A player flying to the "new planet" and landing in a landscape they already know would not feel new. Options (decided 2026-12-27: a):

- a. Accept it for the first version.
- b. Planet 2 arrival north of the camp bands (Badger area / lake shore) and the L12 quests moved there.
- c. Give region 1 of 117 a different look.

## 5. What has to be built

- **Second server pod** that runs a planet chosen by configuration, same image, same MariaDB; MongoDB backups per planet.
- **Routing**: the client connects to the server of its planet (`/connection`, REST of the game).
- **Planet change at L12**: the base on planet 1 goes, the player starts in a start region of planet 2 and keeps level, XP, unlocks and crystals. Staged as a "flight to the new planet".
- **PvP switch per planet** in `isEnemy`, with tests in `razarion-test-share`.
- **Planet 1 content**: terrain, terrain objects, bots, resource and box regions, start regions, quests L1–L11; L11 ends with the departure.
- **Tools on several planets**: editor (incl. region map), recorder, director, social pipeline, `razarion-ai-content` — today all assume planet 117.
- **Planet-117 assumptions in the client**: the radar's fog has the area of the old noob island in the code (`MiniFog.NOOB_AREA`); it has to come from the planet's configuration.
- **Players on L1–L11 today**: move to planet 1 or finish on 117 — to decide.
- **Guilds, first version** (registered players only): create, invite (also by clicking a base), join, leave; guild members are allies in `isEnemy`; ally colour on map and minimap; a guild channel in the chat. A guest who is invited is asked to save their progress. Ranks, membership requests, search and guild text later. The predecessor's guild system (`controltheland`: `GuildService`, `USER_GUILD`, `USER_GUILD_MEMBER`, invitations, requests, ranks president / management / member) is the reference.

## 6. Order of work

1. This concept. ✓
2. Choose the cut (§4). ✓ 1280 × 1280, north shaped anew
3. Local prototype: second local server on another port, same database, planet chosen by configuration; check engine, terrain, backups and recorder with two planets; planet change at L12; PvP switch with tests. **Decision point:** is the technique viable, two pods or one JVM? Built, see §8. ✓ Two pods.
4. Build planet 1. Local first version built, see §8. ✓
5. Make PvP on planet 2 playable: quests from L12 without hanging when nobody is online; protection rules. **Changed 2026-12-27:** planet 2 goes to PROD with PvP and without protection rules; how bad the scrapping is gets measured first (§9), the rules follow from the numbers.
6. Guilds, first version.
7. Rollout: second pod in GKE, routing per planet, migration of L1–L11 players. Prepared and tested on a PROD copy, see §9 and `razarion-server/docker/planet-split/README.md`. Then measure: L11 → L12, players leaving after being scrapped for the first time, players online at the same time.

## 7. Open (deliberately later)

- **Protection rules** on planet 2 (newbie shield, offline protection, level band, fast rebuild, compensation). Decided from the measured scrapping (§9).
- **Guild cost** (crystals, razarion, or free from a level on).
- **Where "Save your progress" goes** on planet 2 (candidates: a guild invitation, after being scrapped for the first time, before the first expensive unlock).
- The departure place on planet 1's coast: where exactly and how it looks.
- ~~Players on L1–L11 at the switch.~~ Their bases on 117 are left out of the restore; they start again on planet 1 at their level (§9).

## 8. Prototype (2026-12-27, local)

Two servers of the same build on one database: planet 117 on 8081 at the root, a PvP copy of it (planet 118) on 8082 under `/planet2`.

**How it works**

- `PlanetConfig.pvp` (column `PLANET.pvp`): on a PvP planet two humans are enemies (`Character.isEnemy(other, pvp)`); bots and `BOT_NCP` as before. Every enemy check of the engine goes through `BaseItemService.isEnemy`; the cockpit colours other players as enemies. Tests: `PvpTest`.
- `razarion.planet.server-game-engine-config-id`: the `SERVER_GAME_ENGINE_CONFIG` row, and with it the planet, a server runs. 0 (default) = the first row, as before.
- `razarion.planet.paths=117:,118:/planet2`: where each planet's server is. Without it there is one planet and nobody is sent anywhere. `PlanetRouteService` resolves level → `GAME_UI_CONTEXT` → planet → path. Tests: `PlanetRouteServiceTest`.
- Routing by path, because the GKE ingress (gce) routes by host and path only: the planet-2 server has `server.servlet.context-path=/planet2`. The client keeps the path in the localStorage (`razarion.planetPath`) and puts it in front of REST, the connection and the health poll - no extra request at start. A server asked by a player of another planet answers the cold context with `planetPath` only; the client stores it and reloads. Terrain and height maps are per planet id and come from any server.
- **Departure since 2026-12-29:** the client first shows beams picking up the units (`departure-show.ts`, about 6 s, can be skipped), then the dialog; the server removes the base 10 s after the level-up (`ServerGameEngineControl.DEPARTURE_MILLIS`).
- Planet change on level-up (also via the backend): the base goes (as surrendered), the client gets `PLANET_CHANGE` and shows a dialog (where he goes, that it is PvP, what comes with him); on "Take off" it reloads straight to the path the packet names and starts on the new planet, where a note welcomes him. Level, xp, unlocks and crystals are the user's and stay. Tried: guest on planet 1, then logged in as admin (L12) in the same browser - lands on planet 2.
- The cockpit shows the planet's name, and "PvP" in red on a PvP planet.
- Backups: per planet id already; both planets write their own.

**Found and fixed on the way**

- `GameUiContextService.load4Level` compared level *ids* with level *numbers* and read an `Optional` - with one row per planet it would have picked the wrong one or thrown.
- A server ran quests and the quest dead-end rescue for players of another planet: the planet-1 server levelled a player on to L13 right after sending him to planet 2. Now a server leaves the quests of another planet's players alone.
- The cleanup of guests marked every player without a connection *to this server* as disconnected - on two servers that is every player of the other planet. Now each server cleans up the players of its own planet only.

**Still open for PROD** (state of the prototype; how each point was solved for the rollout is in §9, what is live in §10)

- Chat, presence, emotes and the community ticker live in one JVM: players on different planets do not see each other there.
- Scheduled jobs and everything that is not per planet (mails, alarms, statistics, social pipeline) would run twice; one server has to be the primary.
- Recorder, director and `razarion-ai-content` speak to one server. The editors edit the planet the page plays since 2027-01-01 (`read4Planet`; before, they always read and saved config 3).
- Client assumptions of planet 117: `MiniFog.NOOB_AREA`, `renderer/paths/planet-117.json` (ground paths), the terrain prefetch of the start planet.
- The level-up costs one reload since 2027-01-01: `PLANET_CHANGE` carries the path of the new planet's server, and "Take off" stores it before it reloads. A client or server without it still takes two (old server, then new one).
- A second pod: `razarion-server-p2` deployment and service, an ingress rule `/planet2/*`, the two properties.

**Assessment:** two pods work with small changes in the engine and client; the work is in what is shared between players (chat, presence) and in the tools. One JVM with several planets would keep chat and tools as they are but needs the engine (Spring singletons) once per planet - the larger change.

### Planet 1, first local version (2026-12-27)

- **Terrain**: 1280 × 1280, cut from 117 (x 0–1280, y 0–1280). From about y 835 the land eases down to a beach; north of a wavy coast line at y ~905 is sea, 10 m deep. In the middle a round headland (x 530–750) reaches to y 1040 as a flat plateau (3 m) with soft sides, the place for the departure. The look is a first sketch.
- **Terrain objects**: the 7 764 objects of 117 that stand on unchanged land; the ones in the new sea and on the beach are left out.
- **Minimap**: the 117 minimap cut to the square, the reshaped north repainted.
- **Bots**: Water 1–4, the extractor and garrison cells, the L10 Spire camps and the Uplink camps stay on planet 1; Badger, Water fronts, island and the rest go to planet 2. A bot configuration belongs to one server only: planet 2 got copies of the Uplink and Spire camps (editor REST, bot configs without id) and quest 492 "L12 Kill 6" counts the copies. On PROD it is the other way round: planet 2 keeps all its bots and planet 1 gets copies, and the quests of L1–L11 point at them.
- **Regions**: resource cells 1–4 and Phase 2 region 1, box regions region 1 and L11; region 2/3 and the island ones stay on planet 2.
- **Fixed on the way**: the terrain shape was built for every planet into one height map field, so with planets of different sizes the last one read (119) replaced the height map on the planet-2 server; the height map warm-up encoded every planet; restoring active quests at start took the players of the other planet too. Each server now builds, warms and restores only its own planet.
- Generated by `razarion-ai-content/scripts/planet1-cut.mjs` (height map, minimap, the terrain objects that stay; reads 117 from a running server, changes nothing). The SQL that creates the planet and rewires config 3 is local only so far; for PROD it becomes a script of its own.

### Planet 2, the landing coast (2026-12-27, local)

The noob island of 117 stays land and becomes the **landing coast** of the PvP planet: every player arriving on L12 starts there, and the flow goes north again.

- **Landing fields**: three fields of 2 × 3 start pads (x 210, 640, 1070; y 55 and 95), the counterpart of the departure headland on planet 1. They are the spawn positions of the new start region "Planet 2 landing coast" (L12, the whole coast x 0–1260, y 0–165); the pads are drawn from them. It replaces the copy of region 1.
- **Two land bridges** over the strait at x 330 and 930, 90 m wide, slightly winding: the way north by land, no transporter after every lost base. They are also the natural choke points for PvP.
- **A lake between the bridges**: the strait there opens north into a lake (x ~400–860, up to y ~395, 5 m deep), room for a water quest on planet 2 (not designed yet). Left and right of the bridges the strait shrinks to a pond each; the east pond keeps a channel to the sea at the planet's edge.
- **Crystals** along the coast (30, evenly distributed) in place of the four noob cells, which are gone from planet 2.
- **The noob island's ground paths** are drawn on a PvE planet only (`GroundPaths.setEnabled`).
- Terrain objects on the pads and the bridges are removed; the vegetation of the island is the same as on the mainland and stays.
- Flow: build up on the coast → over a bridge → Spire and Uplink camps (L12) → Badger (L13) → lake (L14 on).
- **Later, with the protection rules (§7)**: every newcomer lands on the same coast, so that is where the first rule belongs (no attacks in the landing zone, or a shield for arrivals).
- **PROD order**: move the L1–L11 players to planet 1 first; then the island on 117 is empty and can be rebuilt.
- Generated by `razarion-ai-content/scripts/planet2-south.mjs` (height map, minimap, SQL).

## 9. On the way to PROD (2026-12-27)

Planet 1 PvE, planet 2 (117) PvP from the first day, protection rules only once the scrapping is measured.

**Two servers, one database**
- Scheduled jobs: every server cleans only the users of its own planet (guests on their last connection, unverified accounts after 24 h, the guests from before the cookie at start); the history and tracking indexes are idempotent anyway.
- Chat: one chat for both planets. A server sends its own messages at once and relays the other server's from the database every 3 s (`ChatService.relayFromOtherServers`).
- Restore: a server leaves out of its planet's backup the bases of players whose level belongs to the other planet (`ServerGameEngineControl.dropBasesOf`) - the L1-L11 players on 117 the day it becomes planet 2.
- The engine start logs planet and PvP flag; a warm restart reads `PLANET.pvp` again, which is the switch to turn PvP off without a deploy.
- razarion-ai-content: `restart_bots`, `reload_static`, `restart_planet_warm` take `planet` (1 or 2).

**Measuring the scrapping**
- The game history carries the planet. A player's unit or base destroyed by another player (`GameHistory.isPlayerAgainstPlayer`) and a player's base creation are kept 90 days instead of 7.
- `GET /rest/recorder/pvp?days=` and the recorder's MCP tool `pvp_report`: units lost and bases wiped per day and planet; per wipe the minutes since the victim landed, victim and killer level, units lost before, and what the victim did in the next 24 h (rebuilt, played-on, left, open).

**Rollout**
- `razarion-server/docker/planet-split/`: `README.md` (the order), `2-planet-split.sql`, `copy-bots.mjs`, `4-after-bots.sql`; planet 1 from `planet1-cut.mjs --sql 119`, the landing coast from `planet2-south.mjs --planet 117 --config 4`.
- Kubernetes: one deployment template for both pods (`__NAME__`, `__CONTEXT__`, `__CONFIG_ID__`), `razarion-server-planet2.yaml` (service, backend config with the `/planet2` health check, PDB), ingress `/planet2/*`; `deploy.ps1` rolls out both.
- Tested on a fresh copy of the PROD dump of 2026-12-27: the SQL runs and refuses a second run, both servers start (planet 119 PvE, planet 117 PvP), bot copies and quest 492, landing coast on 117, a fresh guest from planet 1 through the L12 dialog onto the landing coast without browser errors.
- First version: the recorder (funnel) and the director watch planet 1; planet 2 is measured by `pvp_report`. Since 2026-12-30 a second recorder process records planet 2 (`razarion-recorder/README.md`, "Two planets").

## 10. Live on PROD (2026-12-28)

Two pods of the same image: `razarion-server` at `/` runs planet 119 "Planet 1" (PvE, L1-L11, config 3), `razarion-server-planet2` at `/planet2` runs planet 117 "Planet 2" (PvP from L12, config 4). One chat. L1-L11 players started on planet 1 again. Image 8052164c4 since 2026-12-28 18:40 UTC.

**Found on PROD and fixed the same day**

- **Twins between the planets** (47b0f9c31): the first requests of a page can open two http sessions with two guests, and the browser keeps the session of one and the anonymous cookie (`raz_anon`) of the other. Planet 2 only has the cookie, took the L12 player for his L1 twin and sent him back, planet 1 sent him on again - a loop. The server now sets the cookie again as soon as it names another player than the session (`AnonymousCookieTwinTest`), and the client stops after two planet redirects in a minute.
- **A stale cookie** (8052164c4): a browser whose cookie names a guest who is gone (cleaned up, or another database) got a new guest but no new cookie - the request had read the old token first, and its transaction (MariaDB repeatable read) did not see the new row the cookie is written from. On planet 2 he was a stranger on level 1 and the page gave up after two redirects. The cookie is now read in a transaction of its own, and a session that has not had its cookie yet gets it on the next request.
- **The welcome note** waits until the new base stands (before, it came with the page and half covered "Deploy here") and takes the full width on a phone (it was one word a line).

**Quests against other players** (on PROD since 2026-12-29): `playersOnly` of the quest comparison ("Players only" in the quest editor) counts only units and buildings of other players, online or not. Bases younger than 30 minutes do not count, so the quest does not send hunters after those who just landed. The fallback when nobody is there: bots count as well while there is no such base, and always after 10 minutes. One each in L14, L17, L19 and L21, see `razarion-server/docker/nemesis-n/README.md`.

**Bases stay on planet 2** (on PROD since 2026-12-29): on the PvP planet (`PLANET.pvp`) no cleanup removes a base or its owner any more - not a guest after an hour, not after 14 days, not an unconfirmed registration after 24 hours. A base goes when somebody destroys it or its owner gives it up. So a quest against other players nearly always has a target, although few players are on at the same time. Planet 1 cleans up as before. The spawn points fill up this way (18 on the landing coast): then the server looks for a free place anywhere in the start region. Bases that were removed before the deploy do not come back.

**The backend page knows both planets** (built 2026-12-30, not on PROD yet). The databases are shared, but who is connected and who has a base only the planet's own server knows. `GET /rest/planet-mgmt-controller/planetServers` names the planets and their paths, and the page asks all of them (`planet-servers.service.ts`): Connections, Users and History show the planet, changes to a player go to the server of his level's planet, deleting a player goes to all. The page itself always reports to the root server and sends its `planetPath` along; startup records and `user_activity` carry the `planetId`, the game table of the funnel has a planet filter (older records: the player's level decides). The reload towards another planet is reported as `redirected` and is no abandoned start any more.

**Automatic backup** (built 2026-12-30, not on PROD yet): every 30 minutes (`razarion.planet.auto-backup-minutes`) each server saves its planet; before, only a shutdown or a click did, and a crash lost everything since the last deploy. Kept are all of the last day and one per day of the week before; the backups of a shutdown or by hand are never thinned out. A planet without a player base is not saved.

**Still open**: protection rules and guild costs (§7); the scrapping is measured with `pvp_report` when asked.
