# Phase 1 Plan: Noob Island

> **Status: live spec, synced to PROD (razarion.com).** Phase 1 (levels L1–L9) is built and playable on **production** (`razarion.com`). **Since 2026-12-28 it is on planet 1** (planet 119 "Planet 1", PvE, server-game-engine 3, served at `/`): a 1280 × 1280 cut of planet 117 with the same coordinates, so every position in this document holds as it is. Planet 117 is now the PvP planet 2 from L12 on, and its noob band is the landing coast there — see [`planet-split.md`](planet-split.md). **§4 bots, §5 quests and §6 map describe PROD as of 2026-12-02** (the noob band of four cells, region bots). §2 units and §3 levels were last synced on 2026-06-03 and are not re-verified here — read the live values from the editor before relying on them. The original design rationale (combat anchors, cost logic) is kept in §2.1/§2.2 as the *why* behind the numbers.
>
> **From 2026-12-29 on, planet 1 is one round island** (planet 120, L1–L11 in one place, a crystal box and the House on it, the crossing at the end of L11). Its layout is in `razarion-ai-content/scripts/planet1-island-layout.mjs`, bots, quests and regions in `planet1-island-config.mjs`, the rollout in `razarion-server/docker/round-island/README.md`. §3 to §6 below still describe the noob band before it.
>
> **Antagonist faction — RazCore:** the Phase-1 enemy bots are the **RazCore** mining corporation (an evil resource-extraction AI; the name is Glencore-flavored, deliberately apolitical). Their bot configs carry the player-facing display names **RazCore Extractor**, **RazCore Garrison**, and **RazCore Platform** (shown as the cockpit title). The player fights RazCore to reclaim the island's Razarion.
>
> **Related documents:** [`progression.md`](progression.md) — strategic multi-phase overview · [`phase-2-plan.md`](phase-2-plan.md) — the next phase (Crystals, boxes, House/Tower/heavy unit) · [`../architecture/bots.md`](../architecture/bots.md) — how outpost and region bots work.
>
> **Bots (PROD 2026-12-02):** the island is a band of **four identical cells** side by side (§6). Per cell: **4 RazCore Extractor camps** and **4 RazCore Garrison camps** (two **region bots**, camps spread over a strip and placed anew at every restart) and **1 RazCore Platform** (naval outpost) — 12 bot configs in all. The June set (6 Extractor outposts, 1 Garrison, 1 Platform) is gone.
>
> **Bot naming convention:** this doc uses **`(Bot1) X`** for the Phase-1 bot units (vs. **`(Bot2) X`** = the new drop-enabled Phase-2 variants, see [`phase-2-plan.md`](phase-2-plan.md) §4.1). On PROD the deployed bot units have **already been renamed** `(Bot) X` → `(Bot1) X` (ids 5, 9, 10, 13, 15, 16, 22, 24), with "Razarion Industries" replaced by "RazCore" in their descriptions. Only the four **undeployed** units (8 Harvester, 14 Powerplant, 17 Radar, 20 Badger) still carry the old `(Bot) X` prefix (§7.1).

## Contents

- [1. Concept & Pacing](#1-concept--pacing)
- [2. Available Units & Buildings](#2-available-units--buildings)
  - [2.1 HP & Damage Anchor](#21-hp--damage-anchor)
  - [2.2 Cost Anchor](#22-cost-anchor)
  - [2.3 Live in-game descriptions (PROD)](#23-live-in-game-descriptions-prod)
- [3. Level Progression](#3-level-progression)
  - [3.1 Combat Capacity Curve](#31-combat-capacity-curve)
  - [3.2 Factory Capacity](#32-factory-capacity)
  - [3.3 XP Curve](#33-xp-curve)
- [4. Bots in Phase 1](#4-bots-in-phase-1)
  - [4.0 Bot Overview](#40-bot-overview)
  - [4.1 RazCore Extractor (region bot, passive)](#41-razcore-extractor-region-bot-passive)
  - [4.2 RazCore Garrison (region bot, autoAttack)](#42-razcore-garrison-region-bot-autoattack)
  - [4.3 RazCore Platform — naval outpost (autoAttack)](#43-razcore-platform--naval-outpost-autoattack)
- [5. Quests](#5-quests)
  - [5.0 Quest & Level Flow](#50-quest--level-flow)
  - [5.1 All Quests (live, L1–L9)](#51-all-quests-live-l1l9)
- [6. Map Layout (Phase 1)](#6-map-layout-phase-1)
- [7. Production Audit (historical, 2026-05-31)](#7-production-audit-historical-2026-05-31)
  - [7.1 Bot unit values (reference for the HP balance pass)](#71-bot-unit-values-reference-for-the-hp-balance-pass)
  - [7.2 Level limits & XP — see §3](#72-level-limits--xp--see-3)
  - [7.4 Bots / 7.5 Quests — history](#74-bots--75-quests--history)
- [8. Known Rough Edges & Open Questions](#8-known-rough-edges--open-questions)
- [9. Status (Final)](#9-status-final)

---

## 1. Concept & Pacing

**Phase 1 region:** the noob band at the south edge of planet 1 (planet 119; until 2026-12-28 the same place on planet 117)
- Coordinates: start region 121, x 0–1260, y 0–200 (§6); the 7-corner island of before the band rework (Oct/Nov 2026) is gone
- Bounded by lake/water; Phase 2 lies across the water

**Gameplay identity:** Mostly-safe tutorial area. The **RazCore Extractor** camps are **passive** (a lone Extractor, no weapon) — the player's first kill (L2). The **RazCore Garrison** camps (a lone Tesla, L5) and the **RazCore Platform** (naval, L7) fight within their realm (`autoAttack`) and gate the two combat quests. Resources are abundant.

**Duration:** 9 levels. An engaged player reaches Level 9 in 30-60 minutes of play.

**Emotional arc per level block:**

| Block | Player feeling |
|---|---|
| L1-L2 | "I'm learning how the game works" |
| L3-L4 | "I can fight and defend myself" |
| L5-L6 | "I have a real army" |
| L7-L9 | "I've mastered the island and I'm ready for Phase 2" |

**Phase 1 → Phase 2 transition:**
At **Level 8** the player unlocks the **Transporter** — a water-borne unit that ferries a Builder across the lake into the Phase 2 region. At **Level 9** a sequence of quests then clears (sells) the old base and rebuilds the economy in the Phase-2 landing region (gives a head start for Phase 2 + frees the island slot for new players). See §5.1, L8–L9.

---

## 2. Available Units & Buildings

All units available in Phase 1 (Live IDs from `base_item_type`).

**Glossary:**
- **DPS** = `weapon.damage / weapon.reloadTime` (sustained damage per second).
- **Buildup** = total work needed to construct this item (`baseItemType.buildup`).
- **Progress** = work produced per second by a Builder or Factory (`builderType.progress` / `factoryType.progress`).
- **Build time** = `target.buildup / producer.progress` seconds. With every producer at progress=1 today, build time in seconds equals the buildup value.

**All HP / cost / combat values below are the *live* localhost values** (read from `base_item_type` on 2026-06-02). §2.1 (combat / HP) and §2.2 (cost) explain the design rationale behind them.

| ID | Name | Role | Cost | HP | Speed | DPS | Range | Buildup | Progress | First unlocked |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Builder | Construction | 50 | 20 | 12 | – | – | 40 | 1 (builds buildings) | L1 (start) |
| 2 | Harvester | Razarion collection | 25 | 12 | 14 | – | – | 7 | 1 (harvest/sec)* | L1 |
| 4 | Factory | Builds Builder/Harvester/Viper | 35 | 40 | – | – | – | 8 | 1 (builds units) | L1 |
| 3 | Viper | Standard combat unit | 10 | 10 | 17 | 5 | 10 | 5 | – | L2 |
| 6 | Radar | Enables minimap | 35 | 30 | – | – | – | 15 | – | L3 |
| 7 | Powerplant | Power supply (for Radar) | 35 | 30 | – | – | – | 15 | – | L3 |
| 11 | Dockyard | Builds Hydra/Transporter (water) | 35 | 40 | – | – | – | 8 | 1 (builds water units) | L6 |
| 12 | Hydra | Water combat unit | 13 | 13 | 10 | 5.83 | 15 | 6 | – | L7 |
| 18 | Transporter | Carries Builder across water | 15 | 10 | 8.33 | – | – | 7 | – | L8 |

Player starts with 1 Builder and **100 Razarion** (`startBaseItemTypeId` 1, `startRazarion` 100).

**Notes:**
- No static defense and no House in Phase 1 — player relies entirely on the mobile Viper/Hydra army. (Tower 21 and House 23 exist as item types but are not in any L1–L9 `itemTypeLimitation`, so they are not buildable in Phase 1.)
- Hydra/Dockyard are water units — give Phase 1 a second front (lake control) in late levels.
- Transporter exists as the Phase 1 → 2 transition mechanic (`itemContainerType` carries 1× Builder, range 20).
- Player house space is fixed at planet-base value (`houseSpace` 16) for all of Phase 1 — see §3 for army-size implications. Every unit consumes 1 house space.
- **Hydra (live):** damage 7, reload 1.2 → **DPS 5.83**, HP 13, cost 13. Note the **(Bot1) Hydra (10)** out-DPSes it (reload 1.0 → DPS 7); the bot-aggressor pass owns that number (§7.1).
- **\*Harvester `progress` is 1** (live), so harvest income is modest; the "time to X Razarion" pacing in §2.2 was written assuming progress 2 — halve the income / double those times for the live config (the live harvest quests Q3/Q8 ask for only 5 / 10 Razarion, so this barely matters in practice).

### 2.1 HP & Damage Anchor

The Phase 1 numbers are derived from two combat anchors that lock everything else:

**Anchor 1 — Viper kills a bot structure in 3 shots:**
- Viper damage = 5, bot structure HP = 15 (Extractor / Refinery) → 5 + 5 + 5 = 15 ✓

**Anchor 2 — 2 Vipers needed to kill 1 (Bot1) Tesla:**
- Constraint: `Viper.HP × Viper.DPS  <  Tesla.HP × Tesla.DPS  <  3 × Viper.HP × Viper.DPS`
- Locked: Viper 10 HP / 5 DPS · Tesla 30 HP / 3 DPS (damage 6, reload 2)
- 1v1: Viper dies in 3.33s, Tesla in 6s → Tesla wins decisively
- 2v1: Tesla dies in 3s; first Viper takes 9 damage and survives at 1/10 HP — both Vipers alive

**Principle — building HP > vehicle HP:** Every building has more HP than every vehicle. Smallest buildable Phase-1 building (Powerplant/Radar 30) > biggest vehicle (Builder 20).

**HP layer (Step 1, locked):**

| Type | Vehicle | HP | | Building | HP |
|---|---|---|---|---|---|
| | Viper *(anchor)* | 10 | | Powerplant | 30 |
| | Harvester | 12 | | Radar | 30 |
| | Hydra | 13 | | Factory | 40 |
| | Transporter | 10 | | Dockyard | 40 |
| | Builder | 20 | | | |

(Live Phase-1 buildings: Powerplant/Radar 30, Factory/Dockyard 40. Tower 35 / House 25 are not buildable in Phase 1 — see §2 notes.)

Bot reference (live): (Bot1) Extractor 15, (Bot1) Refinery 15, (Bot1) Tesla 30, (Bot1) Viper **10** (rescaled to match the player Viper). Undeployed bot units (Harvester/Powerplant/Radar/Badger) still carry old high HP — see §7.1.

**Damage layer (Step 1, partially locked):**
- Viper: damage 5, reload 1.0, DPS 5 ✓
- (Bot1) Tesla: damage 6, reload 2.0, DPS 3 ✓ (LIGHTNING, range 15)
- Hydra: damage 7, reload 1.2, DPS 5.83 (live value)
- (Bot1) Hydra: damage 7, reload **1.0**, DPS 7 — note bot Hydra out-DPSes the player Hydra (shorter reload)
- (Bot1) Viper: HP **10** (rescaled to the player Viper), dmg 10 / DPS 10 — hits twice as hard as a player Viper but dies just as fast. (Bot1) Badger dmg 20 (undeployed)

**Demolition times (Viper alone vs static target, no return fire):**

| Target | HP | Time @ DPS 5 |
|---|---|---|
| Extractor / Refinery | 15 | 3.0 s |
| House | 25 | 5.0 s |
| Powerplant / Radar / (Bot1) Tesla | 30 | 6.0 s |
| Tower | 35 | 7.0 s |
| Factory / Dockyard | 40 | 8.0 s |

A Viper trio razes a full bot outpost (3× Refinery + 1× Tesla ≈ 75 HP) in ~5 seconds of focused fire — appropriate tutorial pacing.

### 2.2 Cost Anchor

Anchor: **Viper = 10 Razarion**. All costs scale relative to Viper, with the building / vehicle hierarchy preserved from Live.

**Cost layer (live, vs. the old pre-rebalance values):**

| Item | Old | Live | × Viper |
|---|---|---|---|
| Viper *(anchor)* | 60 | **10** | 1.0 |
| Hydra | 70 | **13** | 1.3 |
| Transporter | 100 | **15** | 1.5 |
| Harvester | 150 | **25** | 2.5 |
| Factory | 200 | **35** | 3.5 |
| Radar | 200 | **35** | 3.5 |
| Powerplant | 200 | **35** | 3.5 |
| Dockyard | 200 | **35** | 3.5 |
| Builder | 300 | **50** | 5.0 |
| `startRazarion` | 1200 | **100** | — |

(Tower 40 / House 50 keep their target costs but are not buildable in Phase 1.)

**Notes:**
- Hydra sits at 13 (1.3× Viper) — a slight "premium water unit" premium over the Viper.
- `startRazarion` cut harder than unit costs (÷12 vs ÷6) so the player can't skip the first harvest cycle.

**L1 pacing check** (player starts with 1 Builder + 100 Razarion, no pre-placed Harvester):

| t | Action | Razarion |
|---|---|---|
| 0 s | Start | 100 |
| 8 s | Builder finishes Factory (cost 35) | 65 |
| 15 s | Factory finishes Harvester (cost 25); harvest income begins | 40 + income |
| 20-35 s | Factory builds 5 Vipers (10 each); Harvester adds ~30 | ~30 |

→ Complete starter base (Builder + Factory + Harvester + 5 Vipers) ready in ~35 seconds. The L1–L2 build quests (Q1 Factory, Q2 Harvester, Q4 first Viper) are clearable in under 30 seconds.

**Combat-cost efficiency comparison:**
- Old (pre-rebalance): Viper EHP×DPS / cost = 1500 / 60 = **25** per Razarion
- Live: 50 / 10 = **5** per Razarion (5× less efficient)

A small army feels expensive to lose — losing 4 Vipers costs 40 Razarion = a tangible setback. If the economy feels too slow in playtest, raise the live `Harvester.progress` (currently 1) for a faster economy.

### 2.3 Live in-game descriptions (PROD)

The player-facing `description` strings as served on PROD (read 2026-06-03). These are the short cockpit subtitles; they are deliberately curated for consistency. **Producer buildings follow one scheme: Factory → "Builds land vehicles", Dockyard → "Builds water vehicles"** (player and bot identical), since each Factory builds land vehicles (incl. the non-combat Builder/Harvester) and each Dockyard builds water vehicles (incl. the non-combat Transporter) — so "combat units" / "warships" was dropped.

**Player units & buildings:**

| ID | Name | description |
|---|---|---|
| 1 | Builder | Builds and repairs buildings |
| 2 | Harvester | Mines Razarion |
| 3 | Viper | Fast attack unit |
| 4 | Factory | Builds land vehicles |
| 6 | Radar | Reveals the map |
| 7 | Powerplant | Generates electric power |
| 11 | Dockyard | Builds water vehicles |
| 12 | Hydra | Armed warship |
| 18 | Transporter | Ferries units across water |

**RazCore bot units & buildings (deployed `(Bot1)` set):**

| ID | internalName | description |
|---|---|---|
| 5 | (Bot1) Tesla | Strikes attackers with lightning |
| 9 | (Bot1) Dockyard | Builds water vehicles |
| 10 | (Bot1) Hydra | Armed warship |
| 13 | (Bot1) Builder | Builds and repairs enemy structures |
| 15 | (Bot1) Factory | Builds land vehicles |
| 16 | (Bot1) Viper | Fast attack unit |
| 22 | (Bot1) Extractor | Mines Razarion from the ground |
| 24 | (Bot1) Refinery | Refines mined Razarion |

The four **undeployed** units (8 `(Bot) Harvester`, 14 `(Bot) Powerplant`, 17 `(Bot) Radar`, 20 `(Bot) Badger`) are not surfaced to the player and keep their legacy text.

---

## 3. Level Progression

**XP curve (live):** flat, **380 XP total** from L1 to L9 (10 · 30 · 40·5 · 60 · 80).

**Item limits per level** (live `itemTypeLimitation`, read 2026-06-02). "–" = not yet buildable at that level:

| Level | id | xp2Next | Builder (1) | Harvester (2) | Viper (3) | Factory (4) | Radar (6) | Powerplant (7) | Dockyard (11) | Hydra (12) | Transp. (18) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **L1** | 272 | 10 | 1 | 1 | – | 1 | – | – | – | – | – |
| **L2** | 265 | 30 | 1 | 1 | 3 | 1 | – | – | – | – | – |
| **L3** | 270 | 40 | 1 | 1 | 3 | 1 | 1 | 1 | – | – | – |
| **L4** | 271 | 40 | 1 | 1 | 6 | 1 | 1 | 1 | – | – | – |
| **L5** | 273 | 40 | 1 | 1 | 6 | 1 | 1 | 1 | – | – | – |
| **L6** | 274 | 40 | 1 | 1 | 6 | 1 | 1 | 1 | 1 | – | – |
| **L7** | 275 | 40 | 1 | 1 | 6 | 1 | 1 | 1 | 1 | 3 | – |
| **L8** | 276 | 60 | 1 | 1 | 6 | 1 | 1 | 1 | 1 | 3 | 1 |
| **L9** | 277 | 80 | 1 | 1 | 6 | 1 | 1 | 1 | 1 | 3 | 1 |

The live curve is **lean and flat**: only the Viper grows (3 → 6 at L4), Hydra appears at L7 (cap 3), Transporter at L8 (cap 1). Builder, Harvester, and Factory stay at **1** the whole phase. Unlock milestones: Viper L2 · Radar+Powerplant L3 · Dockyard L6 · Hydra L7 · Transporter L8.

**Planet caps (`Planet.itemTypeLimitation`, planet 119 and 117 alike, PROD 2026-12-28):** Builder 5, Harvester 5, Viper 20, Factory 4, Radar 3, Powerplant 5, Badger 10, Dockyard 3, Hydra 10, Transporter 3, Tesla 8, House 7. These are **far above** what the L1–L9 limits grant (Viper 6, Hydra 3, Factory 1, …), so the **per-level limits are the binding constraint** in Phase 1, not the planet caps.

**House space = 20 (`houseSpace`, no House building; 16 until 2026-12-02, see [`phase-2-plan.md`](phase-2-plan.md) §0.5):** the largest L9 composition the level limits even allow is Builder 1 + Harvester 1 + Viper 6 + Hydra 3 + Transporter 1 = **12 units** — comfortably under 20. So **house space is not a binding constraint** in the live Phase 1; the level item-limits cap the army first.

### 3.1 Combat Capacity Curve

```mermaid
xychart-beta
    title "Combat Unit Limits per Level (Viper + Hydra)"
    x-axis ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8", "L9"]
    y-axis "Max Count" 0 --> 7
    line [0, 3, 3, 6, 6, 6, 6, 6, 6]
    line [0, 0, 0, 0, 0, 0, 3, 3, 3]
```

Top line: Viper (caps at 6 from L4). Bottom line: Hydra (water, cap 3 from L7). A small, tight Phase-1 army by design.

### 3.2 Factory Capacity

**Factory stays at 1** for the entire phase (planet cap is 4, but no level raises the per-level limit above 1) — a single Factory is the player's only land-unit producer in Phase 1.

### 3.3 XP Curve

```mermaid
xychart-beta
    title "XP to Next Level (live)"
    x-axis ["L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8", "L9"]
    y-axis "xp2LevelUp" 0 --> 80
    bar [10, 30, 40, 40, 40, 40, 40, 60, 80]
```

A short, mostly flat curve: a quick L1→L2 ramp, a flat 40 XP through the mid-game (L3–L7), then a gentle rise at L8–L9. Total 380 XP across the phase.

---

## 4. Bots in Phase 1

**Live PROD bot set — 12 configs on SGE 3** (read 2026-12-02, all of the **RazCore** faction), three per cell of the band (§6). Since 2026-12-28 SGE 3 runs planet 1 and also carries the two Phase-2 region bots of L10/L11 (L10 Spire camps 1678, Uplink camps 1672) — 14 configs. Extractor and Garrison are **region bots**: one config per cell spreads its camps over a strip of the cell, placed anew at every planet restart; realm and item places are relative to the camp centre. The Platform is an **outpost** at a fixed spot on bot ground. How region bots place their camps: [`../architecture/bots.md`](../architecture/bots.md). Bot config ids change when a script recreates a bot — the **internalName** is the stable anchor.

### 4.0 Bot Overview

```mermaid
flowchart LR
    R["<b>RazCore Extractor</b> ×4 camps/cell<br/>region bot · passive<br/>1× (Bot1) Extractor<br/>L2 first kill (Q365)"]
    T["<b>RazCore Garrison</b> ×4 camps/cell<br/>region bot · autoAttack<br/>1× (Bot1) Tesla<br/>L5 kill a Tesla (Q379)"]
    W["<b>RazCore Platform</b> ×1/cell<br/>outpost · autoAttack · bot ground<br/>Builder + Dockyard + 3× Hydra<br/>L7 sink a bot Hydra (Q388)"]
    R --> T
    T --> W
    style R fill:#d4edda,stroke:#28a745
    style T fill:#f8d7da,stroke:#dc3545
    style W fill:#cce5ff,stroke:#3399ff
```

### 4.1 RazCore Extractor (region bot, passive)
- **Display name:** "RazCore Extractor" · **internalNames:** `(Bot1) Extractor cell 1`–`4`
- **Camps:** 4 per cell, camp centres in the strip **y 40–55** (x cell·315 + 25 … + 290), clearance none, no moving on
- **Camp:** realm radius 20; 1× (Bot1) Extractor (22) within 14 m of the centre, re-pop 20 s — it comes back out of the attackers' weapon reach if there is room, so units left at a camp do not shoot every respawn
- **Behavior:** passive (`autoAttack=false`), **no enragement** (the Tesla / 4-Badger rage states were removed 2026-12-02: they never went off, and would have for good once a realm reached a base, see [`bots.md`](../architecture/bots.md) §3)
- **Role:** the L2 quest Q365 "Destroy 1 Extractor" (counts the item type, any camp)

### 4.2 RazCore Garrison (region bot, autoAttack)
- **Display name:** "RazCore Garrison" · **internalNames:** `(Bot1) Garrison cell 1`–`4`
- **Camps:** 4 per cell at the south edge of the band, camp centres **y 5–9**, clearance 10 m, **moves on**
- **Camp:** realm radius 10; **1× (Bot1) Tesla (5) alone**, 7 m north of the camp centre — fixed, 1 m of play, re-pop 20 s, no builder. The Tesla reaches 15 m, a Viper 10 m; south is the map edge (y 0)
- **No Refinery since 2026-12-06** (`noob-garrison-tesla-only.sql`, PROD 06:11 UTC): from 2026-12-02 a camp was a Refinery (24) at the centre with the Tesla in front of it. 47 % of the players who passed Q379 attacked the Refinery first — the bigger building, no weapon — and lost 2.8 Vipers on average to the Tesla while doing it, against 1.3 for those who went for the Tesla directly (p75 84 s against 38 s; above 60 s 27 % against 7 % before the region bots). Keep L5 camps free of buildings that are not the quest target: a beginner attacks what looks biggest, also on desktop
- **Moving on:** a camp whose Tesla is destroyed is set up anew elsewhere after 20 s, at least 10 m from anybody's items — replaces the old "Camping" rage state (4 Badgers, 175 times a week on PROD)
- **Role:** the L5 quest Q379 "Destroy 1 Tesla" (counts the item type) — one Tesla per fight, as the anchor of §2.1 wants (2 Vipers beat 1 Tesla)

### 4.3 RazCore Platform — naval outpost (autoAttack)
- **Display name:** "RazCore Platform" · **internalNames:** `(Bot1) Water 1`–`4`, one per cell
- **Realm:** ~40 × 46 m on the water north of the cell (cell 1: x 143–183, y 206–252), on bot ground
- **Normal state:** 1× (Bot1) Builder (13) + 1× (Bot1) Dockyard (9) + 3× (Bot1) Hydra (10, re-pop 5 s)
- **Rage "Camping"** after 5 kills: + 3× (Bot2) Marlin + 3× (Bot2) Badger (~100 times a week on PROD) — calms down when no intruder is left in the realm
- **Role:** the L7 quest Q388 "Destroy 1 Hydra" (bot Hydra, item 10)

**Note:** the original four-tier design (Raider Patrol → Camp → Outpost → Fortress with a Badger boss) was **not** built.

---

## 5. Quests

**25 live quests** on server-game-engine 3 (read from PROD 2026-12-02), one table (§5.1) ordered by level. Rewards are XP, three quests also pay Razarion. Each level's quest XP sums exactly to its `xp2LevelUp`. Quests carry no `internalName`; the names below are descriptive, the number is the quest id (as in the recorder and the admin tools).

### 5.0 Quest & Level Flow

```mermaid
flowchart TB
    subgraph L1["L1 · Starter Base"]
        direction LR
        Q358[358 Factory] --> Q359[359 Harvester]
    end
    subgraph L2["L2 · First Combat"]
        direction LR
        Q363[363 Harvest] --> Q364[364 Viper] --> Q365[365 Kill Extractor]
    end
    subgraph L3["L3 · Expansion"]
        direction LR
        Q362[362 Powerplant] --> Q361[361 Radar]
    end
    subgraph L4["L4 · Grow"]
        direction LR
        Q366[366 Harvest] --> Q369[369 Three Vipers]
    end
    subgraph L5["L5 · Raid"]
        Q379[379 Kill a Tesla]
    end
    subgraph L6["L6 · Go Naval"]
        Q386[386 Dockyard on the water]
    end
    subgraph L7["L7 · Naval Combat"]
        direction LR
        Q387[387 Hydra] --> Q388[388 Sink a bot Hydra]
    end
    subgraph L8["L8 · Ferry Across"]
        direction LR
        Q389[389 Transporter] --> Q485[485 Load Builder] --> Q486[486 Sail over] --> Q392[392 Builder ashore]
    end
    subgraph L9["L9 · Move to Phase 2"]
        direction LR
        Q488[488 Clear the island] --> Q395[395 Factory] --> Q489[489 Harvester] --> Q396[396 Radar+PP] --> Q490[490 Harvest] --> Q400[400 Six Vipers]
    end
    L1 --> L2 --> L3 --> L4 --> L5 --> L6 --> L7 --> L8 --> L9
    style L1 fill:#d4edda
    style L2 fill:#d4edda
    style L3 fill:#fff3cd
    style L4 fill:#fff3cd
    style L5 fill:#f8d7da
    style L6 fill:#cce5ff
    style L7 fill:#cce5ff
    style L8 fill:#d1ecf1
    style L9 fill:#d1ecf1
```

### 5.1 All Quests (live, L1–L9)

Level ids: L1=272, L2=265, L3=270, L4=271, L5=273, L6=274, L7=275, L8=276, L9=277. Item ids in parentheses.

| Quest | Name | Lvl | Trigger | Target | Reward |
|---|---|---|---|---|---|
| 358 | Build a Factory | L1 | SYNC_ITEM_CREATED | Factory (4) ×1 | 5 XP |
| 359 | Build a Harvester | L1 | SYNC_ITEM_CREATED | Harvester (2) ×1 | 5 XP |
| 363 | First harvest | L2 | HARVEST | 1 Razarion | 5 XP + 50 Razarion |
| 364 | Build a Viper | L2 | SYNC_ITEM_CREATED | Viper (3) ×1 | 10 XP |
| 365 | Destroy an Extractor | L2 | SYNC_ITEM_KILLED | (Bot1) Extractor (22) ×1 — an Extractor camp (§4.1) | 15 XP |
| 362 | Build a Powerplant | L3 | SYNC_ITEM_CREATED | Powerplant (7) ×1 | 20 XP |
| 361 | Build a Radar | L3 | SYNC_ITEM_CREATED | Radar (6) ×1 | 20 XP |
| 366 | Harvest | L4 | HARVEST | 1 Razarion | 20 XP + 50 Razarion |
| 369 | Three Vipers | L4 | SYNC_ITEM_CREATED | Viper (3) ×3 | 20 XP |
| 379 | Destroy a Tesla | L5 | SYNC_ITEM_KILLED | (Bot1) Tesla (5) ×1 — a Garrison camp (§4.2) | 40 XP |
| 386 | Dock on the water | L6 | SYNC_ITEM_POSITION | Dockyard (11) ×1 in a water polygon | 40 XP |
| 387 | Build a Hydra | L7 | SYNC_ITEM_CREATED | Hydra (12) ×1 | 20 XP |
| 388 | Sink a bot Hydra | L7 | SYNC_ITEM_KILLED | (Bot1) Hydra (10) ×1 — the Platform (§4.3) | 20 XP |
| 389 | Build a Transporter | L8 | SYNC_ITEM_CREATED | Transporter (18) ×1 | 20 XP |
| 485 | Load the Builder | L8 | SYNC_ITEM_LOADED | Builder (1) ×1 into the Transporter | 10 XP |
| 486 | Sail over | L8 | LOADED_CONTAINER_POSITION | loaded Transporter (18) ×1 at a place | 10 XP |
| 392 | Builder ashore | L8 | SYNC_ITEM_POSITION | Builder (1) ×1 across the water | 20 XP |
| 488 | Clear the island (**removed 2026-12-29**) | L9 | — | was: nothing of the player left on the island (it was sold automatically) | 20 XP + 50 Razarion |
| 395 | Factory in Phase 2 | L9 | SYNC_ITEM_POSITION | Factory (4) ×1 in the landing region (122) | 15 XP |
| 489 | Build a Harvester | L9 | SYNC_ITEM_CREATED | Harvester (2) ×1 | 10 XP |
| 396 | Radar & Powerplant | L9 | SYNC_ITEM_POSITION | Radar (6) ×1 + Powerplant (7) ×1 in the landing region | 15 XP |
| 490 | Harvest | L9 | HARVEST | 1 Razarion | 10 XP |
| 400 | Six Vipers | L9 | SYNC_ITEM_POSITION | Viper (3) ×6 in the landing region | 10 XP |

**XP per level (sum):** L1 10 · L2 30 · L3 40 · L4 40 · L5 40 · L6 40 · L7 40 · L8 60 · L9 80 — each equals the level's `xp2LevelUp`.

**Note:** L8–L9 are the **phase transition**: ferry a Builder across the water, (until 2026-12-29) clear the old island base, which the game sold automatically, and rebuild the economy in the Phase-2 landing region (start region 122 "Phase 2 region 1").

---

## 6. Map Layout (Phase 1)

**Region:** start region **121 "Phase 1"**, x 0–1260, y 0–200 — the **noob band**: four identical **cells** of 315 m side by side (cell *n* covers x (n−1)·315 … n·315), land from y 0 (map edge) to ~y 160, water north of it. New players are spread over the cells, so a cell holds a few players at a time.

**One cell, south to north** (cell 1; the others are the same, shifted by 315 m):

| y | What |
|---|---|
| 0 | map edge |
| 5–9 (realms up to 19) | **Garrison camps** ×4 — a lone Tesla (§4.2) |
| 40–55 (realms 20–75) | **Extractor camps** ×4 (§4.1) |
| 77–100 | **Razarion field** — resource region "Phase 1 cell *n*", 8 nodes |
| 120 | **spawn spots** (10 per cell, radius 12) |
| ~160 | shore |
| 206–252 | **RazCore Platform** on the water (§4.3), x 143–183 in cell 1 |
| north | the lake, then Phase 2 |

```mermaid
flowchart TB
    W["Water — RazCore Platform (outpost, L7)<br/>y 206-252"]
    S["Spawn spots y 120 — the player's base"]
    F["Razarion field y 77-100"]
    E["Extractor camps ×4, y 40-55 (L2)"]
    G["Garrison camps ×4, y 5-9 (L5)"]
    W --- S --- F --- E --- G
    style W fill:#cce5ff
    style S fill:#d4edda
    style F fill:#fff3cd
    style E fill:#d4edda
    style G fill:#f8d7da
```

Difficulty rises with distance from the base: the passive Extractors first (~65 m south of the spawn spots), the Garrison Teslas behind them at the map edge (~110 m), the Platform out on the water. The camp layout is random within the strips and changes with every planet restart; region-bot realms are kept apart, so the Extractors and Garrisons never share ground.

**Waterline:** forms the Phase 1/2 boundary. The Transporter crosses it (L8).

---

## 7. Production Audit (historical, 2026-05-31)

> **Superseded.** This section captured the gap between the old aspirational plan and live production on 2026-05-31. **For L1–L9 that gap is now closed** — §2 (units), §3 (levels), §5 (quests), and §4 (bots) document the live config directly. The old player-unit / level-limit / XP-curve audit tables were removed (their content is now the live spec in §2/§3). What remains here is **bot unit reference data** for the one open balance item.

### 7.1 Bot unit values (reference for the HP balance pass)

The (Bot1) unit values currently in production. **Every unit a live bot actually deploys is now on the low tier** (incl. the rescaled Viper, HP 10); only undeployed units still carry old high HP:

| Item | Production | Note |
|---|---|---|
| (Bot1) Tesla (5) | HP 30, dmg 6, reload 2 (DPS 3), range 15, LIGHTNING, price 0 | matches the §2.1 anchor |
| (Bot1) Extractor (22) | HP 15, price 0 | low tier |
| (Bot1) Refinery (24) | HP 15, price 0 | low tier |
| (Bot1) Builder (13) | HP 20, price 50, builds 5/9/14/15/17/22/24 | low tier |
| (Bot1) Dockyard (9) | HP 40, price 35, builds 10 | low tier |
| (Bot1) Factory (15) | HP 40, price 35, builds 8/13/16/20 | low tier |
| (Bot1) Hydra (10) | HP 13, dmg 7, range 15, reload **1.0** (DPS 7), speed 10, price 13 | out-DPSes the player Hydra |
| (Bot1) Viper (16) | HP **10**, dmg 10, range 10, reload 1 (DPS 10), speed 17, price 100 | rescaled to player HP; DPS still 10 |
| (Bot1) Harvester (8) | HP 200, speed 15, harvest progress 2, price 200 | still old high HP |
| (Bot1) Powerplant (14) | HP 400, price 200 | still old high HP |
| (Bot1) Radar (17) | HP 400, price 300 | still old high HP |
| (Bot1) Badger (20) | HP 250, dmg 20, range 20, speed 20, price 150 | not deployed by any live bot |

→ Deployed bot units (Tesla, Extractor, Refinery, Builder, Dockyard, Factory, Hydra, Viper) are all on the low tier. The **undeployed** Harvester/Powerplant/Radar/Badger still carry old high HP — harmless until a bot uses them.

### 7.2 Level limits & XP — see §3

The live level `itemTypeLimitation` and `xp2LevelUp` values are the spec and are documented in **§3** (with level IDs). The old "plan target" comparison columns were dropped. (L10 / id 279 remains a terminal cap with `xp2LevelUp` = 999999999.)

### 7.4 Bots / 7.5 Quests — history

The June 2026 bot set (6 Extractor outposts at fixed spots, one Garrison with Builder + 3 Refineries + 4 Teslas, one Platform) and the 20-quest arc of that time were replaced by the noob band (four cells) and later by region bots (2026-12-02). The live state is in **§4** (bots) and **§5** (quests); the older versions are in the git history of this file.

---

## 8. Known Rough Edges & Open Questions

**Rough edges in the final live config (to watch in playtest):**

- ~~**R1 — Bot combat-unit HP off the low tier.**~~ **Mostly resolved (2026-06-02):** the deployed (Bot1) Viper was lowered **HP 80 → 10** (§7.1), so the Platform's 5× Viper + 3× Hydra is now a fair L7 fight (DPS still 10 each — they hit hard but die fast). Remaining: the **undeployed** Harvester/Powerplant/Radar/Badger still carry old high HP — harmless unless a future bot uses them.
- ~~**R2 — Empty "Mountain" bot.**~~ **Resolved (2026-06-03):** the empty Mountain placeholder (and the old "Beginner seed" bot) were **deleted on PROD**.

**Open questions:**

1. ~~**Existing Live bots / 4-tier plan?**~~ **Resolved:** the four-tier Patrol/Camp/Outpost/Fortress design was dropped; the live RazCore set is in §4 (Extractor and Garrison camps, Platform — per cell).
2. ~~**Existing Live quests:** What quest configs exist today?~~ **Live arc in §5.**
3. ~~**Start Razarion:** Plan doc says 200 (for Phase 1), Live is 1200.~~ **Resolved:** `startRazarion` is **100** (see §2/§3). Forces an immediate Factory + Harvester build before any Vipers.
   - **Caveat:** the ~35 s starter-base pacing in §2.2 assumes `Harvester.progress`=2, but live runs progress 1 (§2) — income is half as fast. Reconcile before trusting the pacing tables.
4. ~~**(Bot1) Tesla in L5-6 outpost:** With 40 DPS and range 15, Tesla is harsh for L5-6 players.~~ **Resolved:** rebalanced to HP 30, dmg 6, DPS 3 (see §2.1) — 1 Viper loses, 2 Vipers win without forced losses.
5. ~~**(Bot1) Badger in Fortress:**~~ **Moot:** there is no Fortress and no Badger boss in the live bot set (§4).
6. **Phase transition route:** The water path from Phase 1 outer edge to Phase 2 — is that route currently navigable? Check heightmap.
7. **SELL quests (Q16 Factory / Q20 Dockyard):** How is `SELL` triggered? Sell system in place?
8. ~~**House space cap (16):**~~ **Resolved (live):** the L1–L9 item limits cap the largest possible L9 army at **12 units** (§3), comfortably under `houseSpace` 16 — so house space is **not** a binding constraint in Phase 1. (If a future rebalance raises the Viper/Hydra caps, revisit.)
9. **No static defense:** With Tower removed, the player relies entirely on the mobile Viper/Hydra army for defense. Is this the desired Phase 1 feel, or should bots also lose their Tesla static defense for consistency?

---

## 9. Status (Final)

**Phase 1 (L1–L9) is complete and playable on PROD (`razarion.com`).** This document is the live spec (§2/§3 last synced 2026-06-03, §4–§6 on 2026-12-02):
- **Units** — live values (§2); player economy/combat on the low tier; in-game descriptions curated & consistent — Factory "Builds land vehicles" / Dockyard "Builds water vehicles", "RazCore" applied (§2.3 / §7.1).
- **Levels** — live `itemTypeLimitation` + `xp2LevelUp` for L1–L9 (§3).
- **Quests** — the 25-quest live arc, each level's XP summing to its `xp2LevelUp`, incl. the Phase-1→2 transition (§5, PROD 2026-12-02).
- **Bots** — per cell of the band: 4 Extractor camps and 4 Garrison camps (region bots) and 1 Platform (§4, PROD 2026-12-02).
- **Planet** — planet 119 "Planet 1" since 2026-12-28; `startRazarion` 100, `houseSpace` 20, caps cover the phase (§3).
- **Map** — the noob band of four cells, bots staggered by distance from the spawn spots (§6).

**Not blocking "final", but tracked (§8):** R1 (bot combat-unit HP) is mostly resolved — the deployed Viper is now HP 10; only the four undeployed units stay high. R2 (empty Mountain bot) is now resolved (deleted on PROD). Plus the remaining open design questions.

Beyond Phase 1, the Crystal / box / House / heavy-unit work is tracked in [`phase-2-plan.md`](phase-2-plan.md).
