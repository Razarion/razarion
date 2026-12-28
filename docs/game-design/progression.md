# Razarion Game Progression Design

This document defines the game flow, progression, and content design for Razarion. It serves as the source of truth for AI-driven content creation via the razarion-ai-content MCP server.

## 1. Game Concept

**Genre:** Browser-based multiplayer Real-Time Strategy (RTS) with a persistent shared world.

**Setting:** All units in the game are robots/machines — there are no human soldiers. Players command fleets of autonomous bots on a mechanized battlefield.

**Core Loop:** Harvest resources → Build base → Deploy units → Complete quests → Fight bots/players → Level up → Unlock new units/buildings → Repeat

**Player Goal:** Build and expand a base on a shared persistent planet, progress through four distinct map phases — from a safe beginner band to competitive alliance warfare. Since 2026-12-28 there are two planets: a PvE planet for learning (L1–L11) and a PvP planet from L12 on (§2).

**Session Length:** Designed for short sessions (10-20 min), with long-term progression across sessions.

---

## 2. Map Phases Overview

The planet is divided into **four geographic phases**. Each phase has its own gameplay identity, bot behavior, unlock mechanics, and difficulty. Players progress from Phase 1 to Phase 4 by leveling up. The phases are physically separated areas on the map.

> **Live state (PROD, read 2026-12-28).** Phase 1 and Phase 2 are built; Phase 3 and Phase 4 exist only as design (§5, §6). The phases on PROD are the **start regions** of the server game engines — there is no separate phase polygon in the config.
>
> **Two planets since 2026-12-28** ([`planet-split.md`](planet-split.md)): **planet 1** (planet 119, 1280 × 1280 m, PvE, server game engine 3, at `/`) holds Phase 1 and Phase 2 region 1 for **L1–L11**; **planet 2** (planet 117, 5120 × 5120 m, **PvP**, server game engine 4, at `/planet2`) holds everything from **L12** on. Planet 1 is a cut of planet 117 with the same coordinates, so the positions below hold on both. On planet 2 the old noob band is the **landing coast** (start region 137).

All phases over the minimap of planet 117 (5120 × 5120 m, origin bottom-left, Y up) as they were before the planet split — Phase 1 and the three Phase 2 regions, Phase 3 and 4 dashed (design only). Phase 1 and region 1 are now on planet 1 at the same coordinates; on planet 2 the band of Phase 1 is the landing coast:

![All phases over the PROD planet minimap](assets/phases.svg)

*(If the SVG doesn't render inline, open [`assets/phases.svg`](assets/phases.svg) directly — it embeds the minimap + the regions. R1–R3 are the start region polygons as they are in the PROD DB. **Known error:** start regions 122/134 do not fit the big lake, see §4.1. The bare minimap: [`assets/planet117-minimap.png`](assets/planet117-minimap.png), from `GET /rest/image/minimap/117`, 1000×1000 px → **5.12 m/px**.)*

### Phase Coordinates

| Phase | PROD region (game coords, origin bottom-left, Y up) | Levels | Status |
|-------|------------------------------------------------------|--------|--------|
| 1 — Noob Band | planet 1, start region **121 "Phase 1"**: x 0–1260, y 0–200 (land up to y ≈ 170, water north of it) | L1–L9 | live |
| 2 — Semi-Noob Frontier | planet 1: start region **122** (L9–L11); planet 2: landing coast **137** (from L12), **134** (L14), **135** (L17) (§4.1): x 0–2200, y 0–2100 | L10–L21 | live |
| 3 — The Siege | x 2000–5120, y < 2500 | design L18–L24 | design only |
| 4 — Alliance Warzone | the rest of the planet (the L-shape north of Phase 2/3) | design L25+ | design only |

- **Phase 1** is a band of four identical 315 m cells side by side, each with its own resource region (295–298), Extractor and Garrison camps (bots 1664–1671) and a water bot (Water 1–4, bots 1601/1652/1654/1659, in the water at y 206–252) — see [`phase-1-plan.md`](phase-1-plan.md) §6. Before the band rework (Oct/Nov 2026) Phase 1 was an island bounded by a 7-corner terrain polygon (x ≤ 810, y ≤ 756); that island no longer exists.
- **Between Phase 1 and Phase 2** lies a water strait (y ≈ 175–295), the only way across is by Transporter (§2 "Phase Transition").
- **Phase 2** has grown past the design rectangle (x, y < 2000): region 3 and the region-2+3 box region reach x 2200, region 2 and 3 reach y 2100. East of x ≈ 2020 a ridge (up to ~50 m high) runs along the whole of Phase 2. **The Phase 3 design boundary (x 2000) overlaps the live Phase 2 region 3** — to be moved when Phase 3 is built.

### Phase Transition

Players transition between phases by reaching a required level. The transition is **not automatic** — the player must actively choose to leave.

**Phase 1 → Phase 2:** at **Level 8** the player loads a Builder into a **Transporter**, sails to the coast and unloads it (quests 485 "Load the Builder", 486 "Sail to the coast", 392 "Unload the Builder"); at **Level 9** the quests clear the noob band and rebuild the economy in Phase 2 (488 "Clear the Noob Island", 489 "Build a Harvester", 490 "Harvest on Phase 2") — a clean "leaving home" moment. Start region 122 (Phase 2 region 1) is open from **L9**. Mechanics live in [`phase-1-plan.md`](phase-1-plan.md) §5.

**Planet 1 → planet 2:** reaching **Level 12** the base on planet 1 goes (as surrendered), a dialog says where the player goes and that it is PvP; on "Take off" the page reloads on planet 2, where he builds a new base on the landing coast (start region 137, x 0–1260, y 0–165) and a note welcomes him once it stands. Level, xp, unlocks and crystals come along. From the coast two land bridges (x 330 and 930) lead north to region 1 of planet 2.

**Inside Phase 2** the player moves on region by region: start region 134 (region 2) opens at **L14**, start region 135 (region 3) at **L17**. In L15 a Badger is ferried to the island in the region-2 lake (quests 498 "Load the Badger", 499 "Sail to the island", 500 "Land on the island").

**Later transitions** (Phase 2→3, 3→4): not built; mechanism TBD.

| Phase | Levels | Theme | Bot Behavior |
|-------|--------|-------|-------------|
| 1 - Noob Band | 1-9 (live, planet 1) | Safe tutorial & early growth | Region camps per cell (Extractor, Garrison) and a water bot per cell; they fight within their realm |
| 2 - Semi-Noob Frontier | 10-21 (live, highest level on PROD: 21; L10-L11 on planet 1, from L12 on planet 2, PvP) | Exploration & unlock | Region camps (L10 Spires, Uplinks, island camps) and fixed outposts guard boxes and crystals |
| 3 - The Siege | 18-24 (design) | Survival & defense | Bots actively attack player bases |
| 4 - Alliance Warzone | 25+ (design) | PvP & diplomacy | Bots can be allied, player conflict focus |

---

## 3. Phase 1: Noob Band

> **Full spec → [`phase-1-plan.md`](phase-1-plan.md)** (units, economy, levels, bots, quests, map). Phase 1 is built and live.

A safe tutorial area where new players learn the game over **9 levels (L1–L9)**. It is the start region 121, a band of four identical cells; new players start in the middle of the band. Bots are region camps that fight within their realm — an Extractor camp and a Garrison camp per cell — plus a water bot per cell in the strait to Phase 2. Resources are abundant (8 nodes per cell), and quests guide the player through every basic mechanic — harvest, build, fight — and finally ferry a Builder across the water to Phase 2. All unit/level/quest/bot/map detail lives in the plan doc; this overview only places Phase 1 in the overall arc (see §2 and the difficulty curve in §10).

---

## 4. Phase 2: Semi-Noob Frontier

> **Full spec → [`phase-2-plan.md`](phase-2-plan.md)** (§0 is the live state: quests L10–L20, bots, unlock rhythm).

Players leave the noob band for a larger, more dangerous frontier. The headline mechanic: **buildings and the stronger combat unit are unlocked by spending Crystals found in boxes**, not by leveling — turning Phase 2 into a treasure hunt where two players at the same level can field different rosters. Defensive bots guard the best crystals; the Spire and the Uplink camps drop a box one time in five. All unit/crystal/box/bot/quest/map detail lives in the plan doc.

### 4.1 Phase 2 Sub-Regions

Phase 2 is divided into **three live sub-regions**, each a start region of its own with a minimal level (the names "Bridgehead", "Lake", "East" are descriptive, not config names). They are mirrored in the razarion-ai-content MCP server (`P2_SUBREGIONS` in `src/index.ts`) and can be overlaid on the live map with `region_map_image(subregions: true)`.

| Sub-region | Start region | Opens at | Levels | Area (game coords) |
|------------|--------------|----------|--------|--------------------|
| 1 — "Bridgehead" | 122 "Phase 2 region 1" (planet 1); on planet 2 the landing coast 137 (L12) | L9 / L12 | L10–L11 on planet 1, L12–L13 on planet 2 | rectangle x 0–1260, y 300–1150 — **wrong on PROD:** reaches into the lake (y ≈ 910–1150) |
| 2 — "Lake" | 134 "Phase 2 region 2" | L14 | L14–L16 | x 0–1260, y 1150–2100 **minus** an ellipse over the island (centre (630, 1550), 405 × 230 m, y 1320–1780) — 55-corner polygon — **wrong on PROD:** the ellipse is still where the island was before 15.12.; the lake south of it (y ≈ 1150–1320) is not cut out |
| 3 — "East" | 135 "Phase 2 region 3" | L17 | L17–L21 | rectangle x 1260–2200, y 0–2100 |

**Sub-region 1 — "Bridgehead" (L10–L13).** The landing zone south of the big lake: the player crosses the strait from Phase 1 and rebuilds here. It exists on both planets: on **planet 1** for L10–L11 (Spire and Uplink camps, the north of it is sea from y ≈ 905); on **planet 2** for L12–L13, reached from the landing coast over the bridges (copies of the Spire and Uplink camps for quest 492, the Badgers for L13).
- Resource region 299 (rich Razarion, type 3, count 100), box regions 38 (3 boxes / 600 s) and 40 "Phase 2 L11 boxes" (x 300–950, y 400–600, 3 boxes / 300 s).
- Bots: **L10 Spire camps** (bot 1678, 5 camps in x 160–1080, y 410–480) and **Uplink camps** (bot 1672, 6 camps in x 295–965, y 480–570) on planet 1; on planet 2 their copies (1680, 1679) and **Badger** (1608, x 476–604, y 672–768) and **Badger 2** (1675, x 772–900, y 660–756).
- Terrain: a pond at x 688–776, y 492–576 next to the west Spire; a hill up to ~34 m at x 880–1170, y 810–1020; the big lake starts at y ≈ 910; start region 122 reaches up to y 1150 into the lake (known error, see region 2).

**Sub-region 2 — "Lake" (L14–L16).** The big lake (x ≈ 110–1150, y ≈ 910–1800) with the island in it (land up to ~42 m, x ≈ 230–1000, y ≈ 1260–1585). **Known error (open):** start regions 122/134 on PROD do not fit the lake. They split at the straight line y 1150, which runs through the lake, so region 1 reaches into the lake; region 2 leaves out an ellipse (centre (630, 1550), y 1320–1780) that no longer covers the lake: the lake and the island moved south on 15.12. (`l14-lake-south.sql`, island −115 m) and the start regions were not moved with them. Meant: the border between region 1 and 2 follows the lake's south shore (y ≈ 910–1290), and region 2 leaves out the whole lake with the island.
- Resource region 300 (type 3, count 73) and 302 "Phase 2 island" (type 3, count 30, ring on the island), box region 39 "Phase 2 region 2+3" (x 0–2200, y 0–2100, box type 3, 10 boxes / 600 s).
- Bots: **Water front** (1609, x 270–340, y 1040–1159) and **Water front 2** (1676, x 885–955, y 1070–1189) in the south of the lake, on the border to region 1, **Water back** (1632, x 597–693, y 1415–1507) in the middle of the island, **Island camps** (1677, 4 camps on the island), **Tesla land** (1633).
- L14 builds a harbour at the lake (quest 501), L15 ferries a Badger to the island.

**Sub-region 3 — "East" (L17–L21).** About half water: sea in the south (y < ~950) and a second lake (x ≈ 1140–2020, y ≈ 1360–2020); the ridge to Phase 3 along x ≈ 2020–2200.
- Resource region 301 (type 3, count 200), box region 39 (shared with sub-region 2).
- Bots: **Team ship** (1635), **Team datacenter** (1640), **Island** (1642), **Messenger** (1647), **Occupy 5m** (1648), **Beach mountain** (1650).

---

## 5. Phase 3: The Siege

### 5.1 Concept

A fundamental shift in gameplay. In Phases 1 and 2, bots were passive or defensive — players chose when to fight. **In Phase 3, bots actively attack player bases.** This creates a survival/defense dynamic where players must:

- Build strong defenses (towers, walls)
- Maintain a standing army to repel attacks
- Manage economy under pressure
- Optionally cooperate with nearby players for mutual defense

The bot aggression is periodic (wave-based), giving players time to recover and build between attacks.

### 5.2 New Units & Buildings

| Name | Role | Unlocked At | Cost | Health | Notes |
|------|------|-------------|------|--------|-------|
| **Artillery** | Long-range siege | Level 18 | 150 Razarion | 100 | Long range, fragile |
| **Fortified Tower** | Heavy defense | Level 18 | 120 Razarion | 400 | Stronger tower variant |
| **Repair Station** | Heals nearby units | Level 21 | 100 Razarion | 200 | Passive area heal |

### 5.3 Bot Behavior: Attack Waves

Unlike Phases 1-2, bots in Phase 3 **actively send attack waves** against nearby player bases.

**Siege Bot (Aggressive)**
- Composition varies by wave:
  - Wave 1: 4 Razabots, 2 Razascouts
  - Wave 2: 6 Razabots, 2 Tanks
  - Wave 3: 4 Razabots, 3 Tanks, 1 Artillery
- Behavior: **Aggressive** — periodically sends units to attack nearest player base
- Attack interval: Every 5-10 minutes (minActiveMs/maxActiveMs)
- Between waves: Rebuilds forces at home base (minInactiveMs/maxInactiveMs)
- Enragement: Escalates wave composition when player destroys bot units

**Siege Fortress (Hard)**
- Composition: 6 Razabots, 4 Tanks, 2 Artillery, 3 Fortified Towers
- Behavior: **Aggressive** — sends large attack waves AND has strong home defense
- Attack interval: Every 8-15 minutes
- Enragement: After losing 5 units → next wave includes +2 Tanks; After losing 10 → adds Artillery

### 5.4 Defense Mechanics

Players need to think about:
- **Tower placement**: Covering approaches to their base
- **Chokepoints**: Using terrain to funnel attackers
- **Standing army**: Keeping units alive between waves, not just building when attacked
- **Economy under siege**: Harvesters may be targeted, requiring escort or protection

### 5.5 Quests

| # | Quest Name | Objective | Condition | Reward |
|---|-----------|-----------|-----------|--------|
| 1 | Brace Yourself | Build 2 Fortified Towers | SYNC_ITEM_CREATED: Fortified Tower x2 | 200 XP, 150 Razarion |
| 2 | First Defense | Survive a bot attack wave (kill 5 attackers) | SYNC_ITEM_KILLED: x5 (botId: Siege Bot) | 250 XP |
| 3 | Artillery Line | Build 2 Artillery | SYNC_ITEM_CREATED: Artillery x2 | 200 XP, 100 Razarion |
| 4 | Siege Breaker | Destroy a Siege Bot base | BASE_KILLED: x1 (botId: Siege Bot) | 400 XP, 300 Razarion |
| 5 | Fortress Storm | Destroy a Siege Fortress | BASE_KILLED: x1 (botId: Siege Fortress) | 600 XP, 500 Razarion |
| 6 | Repair Protocol | Build a Repair Station | SYNC_ITEM_CREATED: Repair Station x1 | 300 XP |

### 5.6 Map Layout

- **Region:** X: 2000–5120, Y: 0–2500, 3120 x 2500 m = 7.80 km²
- Located to the right of Phase 2, separated by terrain barriers along X=2000 (design). On PROD the ridge east of Phase 2 runs along x ≈ 2020–2200 and Phase 2 region 3 reaches x 2200 (§2)
- Harsh, contested territory
- Fewer safe spots — players must create their own safety through defense
- Siege Bot bases are positioned to threaten multiple player build areas
- Resource nodes exist but are in exposed locations (risk/reward)
- Narrow corridors and defensive terrain features encourage smart base placement

---

## 6. Phase 4: Alliance Warzone (Open Design)

> **Status: Early concept — many details TBD**

> **Live since 2026-12-28:** [`planet-split.md`](planet-split.md) brought PvP forward to **L12**, on a planet of its own (planet 1 PvE up to L11, planet 2 PvP from L12). Guilds, protection rules and guild costs come later.

### 6.1 Vision

The endgame phase where the game transitions from PvE to PvP. Key ideas:

- **Bot alliances**: Players can ally with certain bot factions. The allied bot provides support units and defends the player, but expects the player to fight its enemies (rival bots and their allied players)
- **Guild system**: Players form guilds for coordinated attacks, shared defense, and territory control
- **Territory control**: Guilds compete to control resource-rich zones
- **Player vs Player**: The primary conflict is between players/guilds, with bots as allies rather than primary enemies

### 6.2 Bot Alliance Mechanic (Concept)

- Several bot factions exist in Phase 4, each controlling territory
- A player can choose to ally with ONE faction
- Allied bots:
  - Stop attacking the player
  - Provide support units during attacks
  - Share territory (player can build in bot realm)
- In return, the player is expected to fight rival factions (and their allied players)
- Switching alliances has a cooldown and costs resources

### 6.3 Guild Mechanics (Concept)

- Players form guilds (exact implementation TBD)
- Guild benefits:
  - Shared defense: Guild members' bases reinforce each other
  - Coordinated attacks: Quest rewards for guild-wide objectives
  - Territory bonuses: Guilds controlling a zone get resource bonuses
- Guild wars: Guilds can formally declare war, enabling base attacks between members

### 6.4 Open Questions

- How does alliance switching work? Cooldown? Cost?
- How are guild territories defined? Fixed zones or dynamic borders?
- What prevents a dominant guild from snowballing?
- Are there NPC quests in Phase 4, or is it purely player-driven?
- How do new Phase 4 players survive against established guilds?
- What new units/buildings are specific to Phase 4?
- How does the bot alliance affect the economy?

### 6.5 Map Layout (Concept)

- **Region:** L-shaped — X: 0–5120, Y: 2500–5120 plus X: 0–2000, Y: 2000–2500, ~14.42 km²
- Largest area on the map (above Phase 2 and Phase 3)
- Multiple bot faction territories
- Rich resource zones at contested borders between factions
- Open terrain favoring large army battles
- Guild "capitals" — defensible positions for guild HQs

---

## 7. Units & Buildings (Phase 3+ design)

> Phase 1 and Phase 2 rosters live in their plan docs ([`phase-1-plan.md`](phase-1-plan.md) §2, [`phase-2-plan.md`](phase-2-plan.md) §2) — those are the live/real units. The tables below are the **design-stage** roster for the not-yet-built Phase 3 (and Phase 4); names and values are placeholders pending a Phase-3 plan.

### 7.1 Buildings (Phase 3, design)

| Name | Role | Unlock Method | Cost (Razarion) | Health |
|------|------|--------------|-----------------|--------|
| Fortified Tower | Heavy defense | Level 18 | 120 | 400 |
| Repair Station | Area heal | Level 21 | 100 | 200 |

### 7.2 Units (Phase 3, design)

| Name | Role | Unlock Method | Cost | Health | Speed | Weapon |
|------|------|--------------|------|--------|-------|--------|
| Artillery | Long-range siege | Level 18 | 150 | 100 | Very slow | Very strong |

### 7.3 Balance Philosophy (cross-phase)

- Phase 1 units are cheap and fast but individually weak (detail in phase-1-plan).
- Phase 2 introduces specialization through crystal unlocks — not everyone has the same army.
- Phase 3 requires balanced army composition (pure offense fails against waves).
- No single unit should dominate; hard counters should exist between roles (fast vs. artillery, armor vs. light).
- Buildings should be affordable enough that losing a base is recoverable.

---

## 8. Economy

### 8.1 Resources

| Resource | How Obtained | Used For |
|----------|-------------|----------|
| Razarion | Harvested from resource nodes by harvester units | Construction, unit production |
| Crystals | Found in boxes (Phase 2+) | Unlocking new unit/building types |

### 8.2 Cost Scaling by Phase

| Phase | Unit/Building Costs | Resource Availability |
|-------|--------------------|--------------------|
| 1 - Noob Band | see [`phase-1-plan.md`](phase-1-plan.md) §2.2 | Abundant, close to base |
| 2 - Semi-Noob | see [`phase-2-plan.md`](phase-2-plan.md) §2.2 (+ Crystals for unlocks) | Spread out, some guarded |
| 3 - The Siege | 100-200 Razarion (design) | Exposed, requires defense |
| 4 - Alliance Warzone | TBD | Contested between factions |

---

## 9. Level Progression & Unlocks

Strategic level→phase map only. Per-level XP, item limits, and unlocks are in the plan docs — Phase 1: [`phase-1-plan.md`](phase-1-plan.md) §3 (live), Phase 2: [`phase-2-plan.md`](phase-2-plan.md) §3 (unlock spine) / §7.3 (limits).

| Levels | Phase | Where the detail lives |
|-------|-------|------------------------|
| L1–L9 | Phase 1 (live, planet 1) | phase-1-plan.md §3 — live XP (10→80), limits, quests |
| L10–L21 | Phase 2 (live: L10–L11 region 1 on planet 1; from L12 on planet 2, PvP: L12–L13 landing coast and region 1, L14–L16 region 2, L17–L21 region 3) | phase-2-plan.md §0 (live quests and unlocks), §3 (Crystal unlock spine) / §7.3 (level limits) |
| L18–L24 | Phase 3 | design only — Artillery, Fortified Tower (L18), Repair Station (L21) |
| L25+ | Phase 4 | design only — Alliance system |

> **Phase 2/3 boundary is unresolved:** on PROD Phase 2 runs to **L21** (the highest level, 21 levels in all; L18–L21 have quests in region 3), while the Phase-3 design here starts at **L18** — to be reconciled when Phase 3 is built (see phase-2-plan.md §8).

---

## 10. Difficulty Curve Summary

```
Phase 1 (L1-L9):   SAFE        — Learn basics, mostly-passive bots, guided quests   ("from safety to confidence")
Phase 2 (L10-L21): EXPLORATORY — Find crystals, unlock new tech, fight defensive bots ("discovering what's possible"); PvP from L12 (planet 2)
Phase 3 (L18-L24): INTENSE     — Survive bot attack waves, build defenses             ("I need to fight to survive")
Phase 4 (L25+):    POLITICAL   — Choose alliances, guild warfare, player conflict      ("competing with other players")
```

The emotional arc:
- **Phase 1**: Safety → Confidence
- **Phase 2**: Curiosity → Achievement (finding crystals, unlocking tech)
- **Phase 3**: Tension → Mastery (surviving waves, offensive counterattacks)
- **Phase 4**: Strategy → Dominance (alliances, territory, guild power)
