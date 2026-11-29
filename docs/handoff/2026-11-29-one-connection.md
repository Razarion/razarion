# Handoff: one connection per game page (2026-11-29)

This note is for the Claude instance that takes over the follow-up work. It was written by the
instance working in the `razarion3` checkout.

## Status

- **Heartbeat and watchdog**: commit `33b891ad7`, on `origin/master`.
- **One connection (`/connection`)**: the commit that added this note, tested locally in `razarion3` (port
  8082), committed but not pushed or deployed as of this note. Check with `git log origin/master`.

## What was built

- **Before**: a game page held two web sockets, which died independently on PROD:
  - `/systemconnection`, on the page: quests, XP, chat, lifecycle.
  - `/gameconnection`, in the worker: the simulation.
  - Osprey-46 played on without a system connection (no level-up, offline for everybody else).
  - Ember-58 counted as online with no game.
- **Now**: one socket, `/connection`, held by the page (`TeaVMClientServerSystemConnection`).
- **Wire format**: system packets carry the prefix `!` (`ConnectionMarshaller.SYSTEM_PREFIX`). Game
  packets go as they always went.
- **Page and worker**:
  - The page hands game packets to the worker as `{razConn:'msg', text}`, without parsing them.
  - The worker (`TeaVMClientServerGameConnection`) sends `{razConn:'join'|'leave'|'send'}`.
- **Joining the game**:
  - `GAME_JOIN` carries the game session uuid; `GAME_LEAVE` ends it.
  - The server sends the world and game packets only between the two.
  - HOLD or a warm restart stops the engine, not the connection.
  - After a reconnect the page joins again by itself.
- **Server**:
  - `ClientConnectionService` serves `/connection` and keeps two halves on one session:
    - a `ClientSystemConnection` with `shared=true`, which prefixes what it sends;
    - a `ClientGameConnection`, which exists only between join and leave.
  - All sends, on all three endpoints, go through `ConcurrentWebSocketSessionDecorator`. This is
    meant to fix the `TEXT_PARTIAL_WRITING` errors seen on PROD at 09:48:50.
- **Old endpoints**: `/systemconnection` and `/gameconnection` stay for pages loaded before the
  deploy and for the recorder (`razarion-recorder/lib/connection.mjs`).
- **Worker**: its own `TeaVMWebSocketWrapper` and `JwtHelper` are deleted.
- **Backend → Open connections**:
  - New column **Socket**: `1` for `/connection`, `2 (old client)` for an old page, `recorder`.
  - New DTO fields: `OpenConnectionInfo.sharedConnection` and `OpenConnectionInfo.recorder`.
- **Docs**: `docs/architecture/multiplayer-sync.md`, section "One Connection per Page".

## Tested (locally, 8082)

- **Normal start**: base placed, quest arrived. Everything went over `/connection`, including
  `CREATE_BASE`, `MOVE_COMMAND` and `!PING`.
- **Reconnect**: closed the socket by hand. It was back after 13 ms, the page sent
  `!SET_GAME_SESSION_UUID` and `!GAME_JOIN`, the world arrived again, the scenes were kept and the
  builder moved again.
- **Protocol** (JS client in the page):
  - Before join: only system packets.
  - After join: `INITIAL_SLAVE_SYNC_INFO` and the game packets.
  - After `GAME_LEAVE`: only `!PONG`, and no answer to `TICK_COUNT_REQUEST`.
  - A second join: the world again.
- **Watchdog**: a page frozen in Chrome's back/forward cache was closed after 204 s, with its game
  half.
- **Old endpoints**: still answer, without the prefix.
- **Tests**: `ClientConnectionServiceTest`, `ConnectionReplacementTest` and
  `UnregisteredUserCleanupTest` pass, 29/29 in total.

## Not tested

1. **Real HOLD and warm restart** through the admin planet management. Only the protocol was
   checked. Things to confirm:
   - the player stays online during HOLD;
   - `PLANET_RESTART_WARM` arrives;
   - the worker sends `GAME_JOIN` again.
2. **Replay proxy on `/connection`** (`razarion-recorder/lib/replay-server.mjs`). It should answer
   `!PING` and attach the replay on `GAME_JOIN`.
3. **Phone and backgrounded tab**: whether page → worker forwarding adds noticeable latency while
   the main thread is busy rendering.
4. **The Socket column with a real recorder**: there was no recorder locally.

## After the deploy, watch on PROD

- **Backend → Open connections**: the share of `2 (old client)` should fall toward 0.
- **Server log**:
  - `[Reconnect] connection lost/back`, now written by the page, no longer by the worker;
  - `[Heartbeat]`;
  - `Websocket clientGameConnection left` (an engine stop without a close).
- **Should disappear**: `TEXT_PARTIAL_WRITING`.
- **Should not appear**: `SessionLimitExceededException`, which would mean a send was stuck for more
  than 20 s or more than 8 MB queued.
- **Ad conversions**: a startup event to Reddit, X and Meta goes out on every `GAME_JOIN`,
  including reconnects as before, and now also warm restarts. Check whether that inflates the
  counts.

## Once no old clients are left

- Switch the recorder to `/connection` with `GAME_JOIN`. It must stay out of the online and
  presence lists, because it would then get a system half.
- Remove `/systemconnection` and `/gameconnection`:
  - `RazarionServerWebSocketConfiguration`;
  - the `afterConnectionEstablished` and `afterConnectionClosed` methods of both services;
  - `proxy.conf.js`;
  - the replay proxy.
- Simplify the `shared` flag in `ClientSystemConnection`.

## Pitfalls

- **Generated TypeScript**: the types in `razarion-frontend/src/app/generated/razarion-share.ts`
  are generated by `razarion-server` in `process-classes`, which builds after the frontend. With a
  new DTO field, first run `mvn -o -pl razarion-share install` and then
  `mvn -o -pl razarion-server process-classes`, then the full build.
- **`ng serve` hang**: through the dev-server proxy (4200/4400), loading hung at
  `LOAD_AND_START_WORKER`, cause unknown. Test directly against the server on `/game`.
- **Node test clients get 1011**: `HttpSessionHandshakeInterceptor` does not create an HTTP
  session. Test from the browser page instead (`new WebSocket('/connection')` in the console).
- **Three parallel checkouts**: `../razarion` (8080), `../razarion2` (8081) and `razarion3`
  (8082). `razarion3` has its own Maven repo via the git-ignored `.mvn/maven.config` and its own
  ports via `razarion-server/docker/.env`. Instance 1 (`../razarion`) still needs a
  `mvn clean install -DskipTests`, because early builds from razarion3 overwrote its SNAPSHOT jars
  in `~/.m2/repository`.
