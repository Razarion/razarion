# Server Bots

How the RazCore bots of the planet work: the two kinds of bot, how a region bot spreads its camps,
enragement, and how bot configs are changed on PROD. For what the bots of each phase are, see
[`phase-1-plan.md`](../game-design/phase-1-plan.md) §4 and [`phase-2-plan.md`](../game-design/phase-2-plan.md) §5.

Bots run on the server only (game engine MASTER). The browser's game engine is a SLAVE and never starts
bots; the client-side bots of the old standalone tutorial (scenes with `START_BOTS` /
`EXECUTE_BOT_COMMANDS`) were removed on 2026-12-02.

## 1. Two kinds of bot: outpost and region

`BotConfig.type` (`BotType`, MariaDB ENUM column `BOT_CONFIG.type`):

| Type | Places | Instances | Use |
|---|---|---|---|
| **OUTPOST** (or `null`) | realm and item places are **map coordinates** | one bot, one base, at a fixed spot | a guarded base the player attacks, often on a bot-ground patch (`groundBoxEnabled`) |
| **REGION** | realm and item places are **relative to the camp centre 0/0** | `campCount` camps spread over `campRegion`, each a runner and a base of its own | many small camps that should not stand at the same spot every time |

All camps of a region bot run under the **bot's id**, so a quest that names the bot
(`QUEST_COMPARISON_BOT`) counts the kills of every camp without an entry per camp.

### Region bot fields

| Field | Meaning |
|---|---|
| `campRegion` | where the camp **centres** go, in map coordinates (a polygon) |
| `campCount` | how many camps |
| `campClearance` | `null`: other items do not matter. A number: no item of anybody within the realm plus this many metres around a new camp |
| `campMoveOn` | a camp whose items are all destroyed is set up anew elsewhere after the longest re-pop time of its items (at least 10 s). Off: the items come back where the camp stands |
| `realm` | relative to 0/0, e.g. position 0/0 radius 20 |
| item `place` | relative to 0/0, e.g. a Tesla at 0/7 radius 1 |

Ground boxes are not used by region bots (the editor hides them; `movedBy` switches them off).

## 2. How camps are placed (`BotCampSpawner`)

`BotService.startBots` hands every region bot to `BotCampSpawner.start`. For each camp it:

1. draws 300 random candidate centres inside `campRegion`;
2. drops those closer than **2 × realm reach** to another camp of the same bot (realms do not overlap);
3. with a clearance, drops those with any item within realm reach + clearance;
4. sorts them in batches of ten, farthest from the other camps first (best of ten - the farthest of all
   would glue the camps to the edges of the region);
5. takes the first that lies in **no other bot's realm** (`BotService.isInOtherRealm`, centre + 8 rim
   points) and has room on the terrain for every item at its place (`itemsFit`).

At the start the whole layout of a bot is **planned before any camp is set up**, up to 20 times, and the
first plan in which every camp has a spot is used. Placed one at a time, an early camp in the middle of a
narrow strip can take the room of two (the noob-island extractor camps got 3 of 4 in a third of the starts
in a simulation). A camp without a spot tries again every 30 s.

Every camp logs `BotCampSpawner: camp of <internalName> (<id>) at <x/y>`; `no free spot for a camp of ...`
means the region is too small for the camps, their realms and the other bots' realms.

**Pitfall:** `itemsFit` checks every item of a camp on its own. Two fixed items whose places, with their
play (place radius), can come closer than their two radii take each other's spot at random, and one of
them never appears (`Can not find free place for BaseItemTypeId ...` every 3 s). Keep the distance of the
place centres at least the sum of both item radii plus both place radii (garrison camps 2026-12-04: Refinery
3.45 + Tesla 1.1 at 5 m with 2 m of play each failed; 7 m with 1 m each holds - the Refinery is gone
from those camps since 2026-12-06).

**Design rule:** a camp that a quest sends beginners to holds the quest target and nothing else that
can be attacked. The garrison camps of quest 379 (kill 1 Tesla) had a Refinery beside the Tesla from
2026-12-02 to 2026-12-06: 47 % of the players attacked the Refinery first - the bigger building, no
weapon - and lost 2.8 Vipers to the Tesla on average instead of 1.3 (`noob-garrison-tesla-only.sql`).

**Layout rule of thumb:** camp centres + realm radius must stay clear of every other bot realm, also of
other region bots - the bots start in id order and the first one takes the room. On the noob island the
garrison camps (centres y 5-9, realm 10) and the extractor camps (centres y 40-55, realm 20) are stacked so
that their realms just do not touch (y ≤ 19 and y ≥ 20).

## 3. Enragement states

A bot has one or more `BotEnragementStateConfig`s. The first is the normal state; with `enrageUpKills` set
and a next state, the bot goes up a state once **one base** has killed that many of its items **while it
is an intruder in the realm**. Going up removes the items of the current state and puts the next state's
items on the ground. The bot calms down (back to the first state) only when **no intruder is left in the
realm**. Game history logs `BOT_ENRAGE_UP` / `BOT_ENRAGE_NORMAL` (Mongo `game_history`, 7 days).

Pitfall: a player base that stands inside a realm is an intruder for good - the bot never calms down.
Keep realms away from start regions. (The noob-island extractors lost their rage states for this reason
on 2026-12-02; on PROD they had not enraged once in a week, while the old garrison's "Camping" state put
four Badgers before level-1 players 175 times.)

## 4. Editing bots

- **Editor:** in the studio, tab *Planet* → *Bots* → *Edit bot* (`/studio/`, locally `npm run studio:start`). Places, ground
  boxes and slopes are drawn on the map; Shift+drag moves a whole outpost. The unit places and the realm of a region
  bot are relative to the middle of its camp. After saving: *Restart bots* or a warm planet restart.
- **SQL scripts** for bigger changes live in `razarion-server/docker/` and are idempotent:
  `noob-extractor-region-bots.sql`, `noob-garrison-region-bots.sql` (after the extractor one; `garrison-camps-spacing.sql` for a database set up before 2026-12-04; then `noob-garrison-tesla-only.sql`, which takes the Refinery out of the camps),
  `q412-spire-camps.sql`, `l11-build-unlocked-vipers.sql`, `phase2-unlock-rhythm.sql` (then `drop-viper-camps.sql`), `region-bot-ground-decals.sql`,
  `drop-client-bot-scenes.sql`. Camps have no bot ground: their fixed buildings need a ground decal on
  their type (`BaseItemType.groundDecalRadius`), or they stand on bare terrain. Order on PROD: deploy the server version first
  (Hibernate `ddl-auto=update` adds the columns), then the scripts, then a warm planet restart
  (`POST /rest/planet-mgmt-controller/restartPlanetWarm`).
- **Check after a restart:** the `BotCampSpawner` lines in the server log. A warm restart logs a few
  hundred `Item did not belong to SyncItemContainerService` errors while the old bots are torn down - known
  noise, not caused by the change.

## 5. Code map

| Class | Role |
|---|---|
| `razarion-share/.../config/bot/BotConfig` | config DTO; `campTemplate()`, `movedBy(delta)` |
| `.../config/bot/BotType` | `OUTPOST`, `REGION` |
| `razarion-share/.../planet/bot/BotService` | starts the bots, `isInOtherRealm` |
| `.../planet/bot/BotCampSpawner` | spreads and moves the camps of region bots |
| `.../planet/bot/BotRunner` | one bot base; `setOnWiped` for moving on |
| `.../planet/bot/BotEnragementState` | enragement |
| `razarion-server/.../model/engine/BotConfigEntity` | JPA entity (`BOT_CONFIG`) |
| `razarion-frontend/projects/studio/.../tasks/planet` | editor of quests, bots and regions |
