# Nemesis: the way through the levels as an "n"

Planet 2 "Nemesis" (planet 117, L12 to L21, server game engine config 4). Before, the quests sent the player back to the
landing coast again and again, and L12 took a base for granted that nobody has after the planet change. Now the way leads
once over the map: up the west side, over the lake's north shore to the east, down the east side.

**On PROD since 2026-12-29 20:49 UTC** (image 09660be45): 45 quests, 222 players moved. Backup before it: `prod_2026_12_29_before_nemesis_n.sql.gz`.

| Level | Where | Quests |
|---|---|---|
| L12 | landing coast | new: Factory, Harvester, harvest 10 (gives 50 Razarion and the crystal for the first unlock) |
| L13 | camps north of the coast | 417, 491, 492 (were L12) |
| L14 | Badger | 421, 423, 424 (were L13), new: attack other players (2) |
| L15 | the lake's south shore, second base | new Factory at the lake, 501, 493, 418, 437, 435, 436 (were L14; 494 dropped) |
| L16 | island in the lake | 444, 498, 499, 500, 445, 446 (were L15) |
| L17 | the lake's north shore, Tesla land | 495, 496, 497, 465 (was L19), 453, new kill 3 at the new camps, new: attack other players (3), 454 |
| L18 | north-east lake | 455, new Dockyard, 456, 458, 462 (were L16 to L18) |
| L19 | east shore | 461, new: attack other players (5), 466 |
| L20 | Beach mountain | 481, 482 |
| L21 | last island | 483, new: attack other players (8), new Dockyard, 484 |

**Quests against other players** (`playersOnly` of the quest comparison, "Players only" in the quest editor): units and
buildings of other players count, online or not, but not of a base younger than 30 minutes, so the quest does not send
hunters after those who just landed. Few players are on at the same time, so bots count as well while there is no such
base, and always after 10 minutes. The quest cockpit says so.

The same server version keeps every base on Nemesis for good (`PLANET.pvp`); see `docs/game-design/planet-split.md`.

`1-quests.sql` also changes:
- **Bot**: "North shore camps", a copy of the Uplink camps, three of them, x 600 to 920, y 1800 to 1870.
- **Unlocks** 6, 7, 10 to 13 one level up, with their quests.
- **Limits**: Factory 2 from L15; Dockyard and Transporter 2 from L18, 3 in L21.
- **Start regions**: 134 from L15, 135 from L18. 134 gets the corrected lake (`../p2-start-regions-lake.sql`) and start
  spots on the south shore. The landing coast's start spots are switched on (`findFreePosition` was 0, so everybody landed
  at random on the coast), the middle field first.

`2-players.sql`: players of old L13 to L17 go up one level, with their quests; everybody from L12 on starts the level again.

## Order

On PROD `switch.sh` does steps 1 to 4 right before the rollout: `deploy.ps1 -WhenEmpty -BeforeRollout razarion-server/docker/nemesis-n/switch.sh`.

0. The server and client need `playersOnly` (2026-12-29): an old server counts any kill in these quests.
   The server also needs the crystal fix (`ServerLevelQuestService.passQuest`, 2026-12-29): before it no quest ever paid its crystal,
   and a player without one cannot pass 417 in L13.
1. Back up the database.
2. Stop the planet 2 server: it would write its players back over the change.
3. `mariadb razarion < 1-quests.sql`: the last line must be 45 / 0 / 0.
4. `mariadb razarion < 2-players.sql`: the first two numbers must be 0.
5. Start both servers. The log of planet 2 shows three "North shore camps".

Way back: restore the dump. Both scripts refuse a second run. The table `nemesis_n_player` keeps the old levels and can go
later.
