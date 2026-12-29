# Multiplayer Synchronization Architecture

This document describes how units and game state are kept in sync across multiple connected browser clients.

## Overview

Razarion is **server-authoritative without local prediction of commands**:

1. **Commands go to the server**: the browser that issues a command sends it and does nothing else
   with it; the unit starts moving when the server's TickInfo arrives (one round trip)
2. **Position Sync (TickInfo)**: the server sends the state of items that changed, and of moving
   human units every `MOVING_SYNC_TICKS` (2 s). In between, the worker runs the same engine
   (ORCA, paths) on its copy of the world

```
Browser A (Sender)                Server (MASTER)              Browser B (Receiver)
     |                                |                              |
     |--- MoveCommand -------------->|                              |
     | (not executed locally)        | (execute on MASTER)          |
     |                               |-- tick: ORCA, movement -->   |
     |                               |                              |
     |<-- TickInfo (positions) ------|------- TickInfo ----------->|
     | (apply, simulate in between)  |                              | (apply, simulate in between)
```

### A third arrow used to be here

The server also broadcast each command to the other clients, which executed it locally and
predicted its outcome. That half was removed from the client in `4adfe4d75` ("removal of local
command forwarding in SLAVE mode"), as part of fixing a SharedArrayBuffer race — but the server
went on sending for seven months. `AbstractServerGameConnection` has no case for those packets,
so every recipient threw `IllegalArgumentException: Unknown Packet` on arrival.

It reached the tracking as `ENGINE_ERROR`: over seven days, 330 of them in 18 % of all sessions,
and concentrated where it mattered — 59 % of the sessions that got as far as issuing a command saw
one, against 6 % of the sessions that never placed a base. The broadcast is gone as of this
document's revision.

The consequence for anyone reading this to understand latency: **another player's units move on
your screen only as fast as TickInfo arrives.** There is no longer a faster path, and there is no
prediction of what somebody else did.

## Client Modes

- **MASTER** (Server): Executes all game logic, is authoritative for positions. Sends TickInfo to all clients.
- **SLAVE** (Browser): Sends its player's commands to the server and simulates between TickInfos.
  Learns about everything, its own commands included, from TickInfo.

## Reconnecting: the snapshot replaces the world, it does not add to it

The server sends the **full** picture of the world on every `afterConnectionEstablished` — not what
changed, and not only on the first connection. A mobile game socket closes far more often than a
desktop one (`Code: 1006 WasClean: false` on a radio handover is routine), so a client sees this
snapshot repeatedly.

`PlanetService.initialSlaveSyncItemInfo()` therefore clears the slave world before applying a
snapshot that arrives into a populated one:

```
if (!syncItemContainerService.isEmpty()) {     // a reconnect, not a first connect
    baseItemService.clearSlave();              // quiet removal, per item
    resourceService.clearSlave();
    boxService.clearSlave();
    syncItemContainerService.clear();
}
```

**"Quiet" is the requirement.** Each `clearSlave()` tells the UI the item is *gone*
(`onSyncBaseItemRemoved` → a plain id in the worker's removed list), never that it *died*
(`onSyncBaseItemKilledSlave` → explosions, sounds, quest progress). A reconnect must look like a
redraw, not like the player's base being destroyed. For the same reason `clearSlave()` does not go
through `removeSyncItem`, which carries base bookkeeping, energy accounting and an
`onBaseRemoved` that quests listen to. Nothing died.

The first connection is untouched: the container is empty, nothing is cleared, and the path is
exactly what it always was.

### What this fixed

**PROD, 2026-08-30.** A phone's socket closed five seconds after the player placed their factory.
The snapshot was applied additively, sixteen ids collided, and
`SyncItemContainerServiceImpl.initAndAddSlave()` — which put into the map *before* checking whether
the id was free — replaced each positioned item with the half-built newcomer and only then threw.
Every caller catches and logs, so the wreckage stayed: items with no `syncPhysicalArea`, and
`onPostTick failed` for every item on every tick from then on. The player watched a factory that
never finished and units that had vanished; only a browser reload recovered it.

Both halves are fixed — the check now precedes the mutation in `initAndAdd` **and**
`initAndAddSlave` (the master's ids are generated, so it cannot collide there, but the mistake was
the same), and the snapshot is idempotent. `SlaveReconnectTest` covers both and fails on the old
code with the exact production message, `no syncPhysicalArea|null`.

## Command Flow

### 1. Player Issues a Command (Browser A)

`CommandService.executeCommand()` in SLAVE mode only hands the command to
`gameLogicService.onSlaveCommandSent()`, which sends it to the server. The worker does not run it:
the unit gets its path with the next TickInfo that carries it.

### 2. Server Receives Command

`ClientGameConnection.onPackageReceived()`:
- Deserializes the command
- Executes it on the **MASTER** simulation via `CommandService.executeCommand()`

```
ClientGameConnection
  -> commandService.executeCommand(cmd)    // MASTER queues for next tick
```

That is the whole step. It used to also broadcast the command to every other client — see
*A third arrow used to be here* above for what that cost and why it is gone.
`BaseCommand.forwardedByConnection` went with it: the flag was set on every command and read by
nobody.

### 3. Other Clients Learn About It

Only through TickInfo, below. There is no command-shaped message on the wire from server to
client, and `AbstractServerGameConnection` deliberately has no case for one.

### 4. Server Sends TickInfo

After each game tick, the server sends position/state snapshots for items that changed:

```
PlanetService.tick()
  -> pathingService.tick()       // ORCA collision avoidance, movement
  -> baseItemService.tick()      // command execution, item lifecycle
  -> syncService.sendTickInfo()  // batch all notified items into TickInfo
```

Items are registered for TickInfo via `syncService.notifySendSyncBaseItem()` when:
- A command starts executing (in `BaseItemService.executeCommand()`)
- A unit stops or becomes idle
- A unit is spawned or deleted

### 5. Client Applies TickInfo

`AbstractServerGameConnection` → `BaseItemService.onTickInfo()` → `SyncPhysicalMovable.synchronize()`
takes the server's position, angle, velocity and path as they are. The path comes as the way points
still ahead plus up to 16 behind the current one, and the index of the current one
(`Path.fillSyncPhysicalAreaInfo`): the worker steps back with the server when its way point goes out
of sight (`Path.retreatToVisible`). Without them it drove on towards the hidden way point and jumped
at the next sync - groups next to a factory or terrain objects, up to 10 m on a desktop (fixed
2026-12-22).

## Tick Alignment: when a TickInfo is applied

The TickInfo of tick N is the server's state **after** tick N. The worker's own tick count runs on
its own timer; how a TickInfo meets it decides whether it is applied exactly:

- **Ahead of the worker** (N > worker tick): queued, and taken in at the start of worker tick N + 1,
  before that tick is simulated (`PlanetService.run` → `processPendingReceivedTickInfos(tickCount - 1)`).
  Until 2026-12-22 it was taken in before tick N, and the worker simulated tick N once more from
  there - a tick ahead of its own count, and put back by a tick by the next info that came late.
- **On time** (N = worker tick): applied as it is.
- **Late** (N < worker tick): `StaleTickInfoPredictor` drives the unit along its way points for the
  missing ticks, speeding up and braking like the engine, but without ORCA. In a group that is not
  exact, and the error grows between two syncs.
- **More than 5 ticks behind** (`MAX_TICKS_BEHIND`, `catchUpWithServerTick`): up to 50 ticks
  (`MAX_TICKS_FAST_FORWARD`, 5 s) the worker runs the missing ticks at once (`PlanetService.fastForwardTo`),
  taking in the queued TickInfos on the way, so the units drive on as on the server. TickInfos that
  queued up while the page stood still come at once, each a catch-up of its own; one that takes longer
  than 100 ms (`MAX_FAST_FORWARD_MILLIS`) jumps the rest, so a slow phone does not freeze. Further behind - a
  tab in the background - it jumps to the server.s tick; units without a TickInfo since then stay where
  the worker left them. Until 2026-12-23 it always jumped.

### Jitter buffer: `SlaveTickPacer`

Since 2026-12-22 the worker keeps itself just behind the server, so that TickInfos are on time
instead of late. `PlanetService.onServerTickInfo` records the margin of each TickInfo (its tick minus
the worker's at arrival); `PlanetService.run` asks the pacer how many ticks to run:

- a late TickInfo (margin < 0) makes the worker skip that many runs (at most 3): it stands 100 ms
  each and falls back behind the server;
- a window of at least 2 s and 5 TickInfos whose smallest margin was 2 or more makes it run one tick
  twice, so the delay shrinks again when the network gets faster;
- after the world arrives (`INITIAL_SLAVE_SYNC_INFO`) the worker starts two ticks behind.

The price is the margin: on a mobile network an order shows up to 100-200 ms later than before. A
worker that gets no TickInfo (nothing changes on the planet) keeps its pace.

`LinkedGame` (razarion-test-share) runs a server and a worker on one virtual clock with a network
and a worker that loses ticks; `SyncStutterTest` measures what the player sees, `GroupSyncJumpTest`
guards groups at no jump on a desktop and a mobile network, `WorkerPacingTest` the worker's lag as
the network changes. Measured 2026-12-22, largest correction, before → after the fixes of that day:

| Scenario | desktop | mobile network | phone under load |
|---|---|---|---|
| one unit, 120 m | 0 → 0 | 0.17 m → 0 | 1.5 m → 0 |
| 9 units past a factory | 5.5 m → 0 | 7.2 m → 0 | 1.5 m → 0 |
| 25 units round terrain objects | 10.2 m → 0 | 15.0 m → 0 | 8.5 m → 11.0 m → 0 (2026-12-23) |

The 11.0 m were the catch-up jump; since 2026-12-23 the worker runs the missing ticks instead.
`SyncInActionTest` (a fight, a crossing with a transporter) and
`PlantClusterSlaveSyncTest#driveOutOfThePlantsOnEveryBrowser` add 0 m under all three conditions;
the crossing on a phone showed 1.22 m before the change.

## Factory progress on the worker

The worker builds on by itself between two syncs, with the same formula as the server
(`SyncFactory.tick`), and pays each step from its own Razarion count. That count drifts: harvesting
is simulated on both sides, but only quest rewards, sales and the inventory correct it
(`RESOURCE_BALANCE_CHANGED`). A worker that thought it had Razarion built on while the server stood
still, and the next sync threw the factory back - on a PvP planet with 0 Razarion it went up and
jerked back over and over (PROD 2026-12-28).

- **The server says when it waits.** On the first step it cannot pay, the master sets
  `waitingForRazarion` and syncs it at once (`SyncBaseItemInfo.factoryWaitingForRazarion`). It clears
  it once the base has the price of 2 s of building (`RESUME_TICKS`), and syncs again.
- **The worker does not build while the server waits**, and `progressOfLateInfo` takes the larger
  of the server's and its own progress then - the factory never goes back.
- **The count goes along.** The worker pays nothing while it holds, so the server sends the base's
  Razarion with each of these syncs (`RESOURCE_BALANCE_CHANGED`).
- **The player sees it.** The worker sends the ids of the own waiting factories to the UI
  (`FACTORY_WAITING_FOR_RAZARION`, comma separated, only on a change); the cockpit marks the Razarion
  field red with "not enough - harvest" (an hourglass on a phone), and a small icon stands over each such
  factory (`BabylonBaseItemImpl.setStatusIcon`, re-linked when the real model replaces the
  placeholder). An own radar without power gets the same kind of icon (`displayRadarsWithoutPower`).

A **builder** follows the same rules (`SyncBuilder.waitingForRazarion`, `builderWaitingForRazarion`): the
worker holds the site while the server waits, the server sends the site's progress. The worker reports
the site's id together with the waiting factories, so the site gets the icon and the cockpit the
warning, and the quest tip sends a harvester out (`DecisionInput.waitsForRazarion`).

Tests: `BuilderWaitsSlaveTest`, `FactoryProgressSlaveTest` (`workerThinksItHasRazarion` fails without the change).

### Picking a box at an obstacle

`CommandService.pickupBox` sends the pick also when the box itself is unreachable, with a path to
the nearest free spot. The unit then stopped short and the pick was dropped - the player needed
several tries (PROD 2026-12-28). Out of reach at the end of its way, the master plans again from
there, up to `MAX_BOX_REPLANS` (3) times, before it gives up; the worker only waits.
Test: `BoxPickReplanTest`.

## One Connection per Page

Since 2026-11-29 a game page holds one WebSocket, `/connection`. The page holds it (`TeaVMClientServerSystemConnection`), not the worker:

- **System packets** (quests, XP, chat, lifecycle, heartbeat) start with `!` (`ConnectionMarshaller.SYSTEM_PREFIX`). The page handles them.
- **Game packets** go as they always went. The page hands them to the worker untouched, as `{razConn: 'msg', text}`. The worker's `TeaVMClientServerGameConnection` sends through the page as `{razConn: 'send', text}`.
- **Joining the game:** the worker joins with `GAME_JOIN` (with the game session uuid) and leaves with `GAME_LEAVE`. The server sends the world (`INITIAL_SLAVE_SYNC_INFO`) and the game packets only between the two. A HOLD or a warm restart stops the engine, but the connection stays up.
- **After a reconnect** the page joins again by itself, and the world comes whole again.

On the server, `ClientConnectionService` keeps the two halves on one session: a `ClientSystemConnection` and, while the worker has joined, a `ClientGameConnection`. Sends go through a `ConcurrentWebSocketSessionDecorator`.

Before this, each page held two sockets, and they died independently. A player could play on with no system connection (no level-up, offline for everybody else), or show as online with no game. `/systemconnection` and `/gameconnection` stayed for pages loaded before the change and for the recorder until 2026-12-06, when they were removed.

The recorder joins on `/connection` too (`GAME_JOIN` with an empty uuid). It gets a game half only, read-only, and no system half: it is no player and stays out of the online and presence lists.

## Key Files

### Server

| File | Purpose |
|------|---------|
| `razarion-server/.../ClientGameConnection.java` | WebSocket endpoint per client, receives commands and runs them on the MASTER |
| `razarion-server/.../ClientGameConnectionService.java` | Manages all connections and `sendTickinfo()` |
| `razarion-server/.../ServerSyncService.java` | Implements `SyncService.internSendTickInfo()` for server-side broadcast |

### Shared (Server + Client)

| File | Purpose |
|------|---------|
| `razarion-share/.../CommandService.java` | MASTER/SLAVE command routing |
| `razarion-share/.../BaseItemService.java` | Command execution and item lifecycle |
| `razarion-share/.../SyncService.java` | Abstract TickInfo accumulation and dispatch |
| `razarion-share/.../PlanetService.java` | `initialSlaveSyncItemInfo()` — applies the snapshot, replacing on reconnect |
| `razarion-share/.../SlaveTickPacer.java` | Keeps the worker's tick just behind the server's (jitter buffer) |
| `razarion-share/.../SyncItemContainerServiceImpl.java` | `initAndAddSlave()` — refuses a taken id without touching what is there |
| `razarion-share/.../SyncPhysicalMovable.java` | `synchronize()`, movement physics |
| `razarion-share/.../Path.java` | Way point following; `fillSyncPhysicalAreaInfo()` / `synchronize()` carry the way point index |
| `razarion-share/.../StaleTickInfoPredictor.java` | Brings a late TickInfo up to the worker's tick |
| `razarion-share/.../AbstractServerGameConnection.java` | Client-side WebSocket handler. Deliberately has no case for command packets - see above |

### Client (TeaVM)

| File | Purpose |
|------|---------|
| `razarion-client-worker-teavm/.../TeaVMWorkerMarshaller.java` | Marshals commands to JSON on the way out, TickInfo on the way in |

## ORCA Collision Avoidance

The ORCA (Optimal Reciprocal Collision Avoidance) algorithm runs on both server and client. It is **deterministic** given the same inputs:
- `PathingService.tick()` iterates units in ID order (`TreeSet<Comparator.comparingInt(SyncItem::getId)>`)
- `ItemVelocityCalculator` iterates neighbors sorted by distance + ID
- Same unit positions + velocities = same ORCA output

However, clients diverge from the server when a TickInfo is applied with a prediction (late, see
*Tick Alignment*) or after a catch-up jump: the neighbours then differ, and ORCA in a crowd amplifies it.

TickInfo corrects this drift periodically.

## Bot Commands

Bot commands are executed server-side only. They go through `BaseItemService.executeCommand()` which calls `syncService.notifySendSyncBaseItem()`. Clients receive bot unit updates via TickInfo position sync, not via command forwarding.

Player commands and bot commands take the same road out: both run on the MASTER and both call `notifySendSyncBaseItem()` for TickInfo inclusion. There is no longer any distinction on the wire - a `forwardedByConnection` flag used to mark the first kind and was read by nobody.
