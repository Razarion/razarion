import {Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {FirstInteractionJson, TrackerControllerImplClient} from '../../generated/razarion-share';
import {TypescriptGenerator} from '../../backend/typescript-generator';

/**
 * What the player did with the controls, the first time they did it.
 *
 * The funnel counts how many mobile players stop before the first quest but cannot say whether
 * they were able to steer at all. Until touch support existed the camera answered only to WASD and
 * the mouse wheel, and the evidence for that was indirect - tips complaining their target was off
 * screen. Absence is the signal here: a session that never reports CAMERA_PAN_TOUCH never found
 * the gesture, against the denominator of sessions that started successfully. That is a yes/no
 * question and needs days of data, not the weeks a rate comparison needs.
 */
export type InteractionKind =
/**
 * A pointer went down on the game field, before anything has been decided about what it was. The
 * only kind here that is not an outcome.
 * <p>
 * Every other kind records something that worked, so a finger that touches the screen and gets no
 * answer leaves no trace at all - and the paid mobile cohort produces exactly that: 37 sessions
 * with a running game in seven days, one interaction between them, no base. That number cannot
 * tell "never reached for it" from "reached for it and the game did not respond", and those are
 * opposite repairs. Against this it can.
 * <p>
 * Reported for a mouse as well as a finger. The question is mobile, but a kind that exists only on
 * one device cannot be checked against the other.
 */
  | 'POINTER_DOWN'
/**
 * A pointer went down anywhere on the page, seen from the window in the capture phase rather than
 * from the canvas.
 * <p>
 * The pair POINTER_DOWN / POINTER_DOWN_PAGE is the point: the second without the first means the
 * touch arrived and something else took it, and neither means the browser never delivered it. See
 * {@link PagePointerProbe}, which carries the landing site in the detail.
 */
  | 'POINTER_DOWN_PAGE'
/**
 * Which build of the client the browser is running, as the bundle's file name. Not a player action
 * at all - see {@link clientBuildStamp} for why a deploy is not proof that anybody is running it.
 */
  | 'CLIENT_BUILD'
/**
 * The running game engine hit something it could not carry out. Not a player action, and the only
 * kind here that is a defect rather than an observation.
 * <p>
 * It exists because the engine's own failures were console-only, and on a phone in an in-app
 * browser there is no console. The Meta cohort renders terrain, resources and the bot ground area
 * but never a single unit, building or bot - and the tick stream, which is the one channel that
 * carries those, answers "could not build a tick" in silence when it fails. The detail names what
 * failed.
 */
  | 'ENGINE_ERROR'
/**
 * Where the seconds before the game went: downloading, parsing, booting. Not a player action.
 * <p>
 * Half of the in-app sessions are lost between PAGE_LOADED and WASM_BOOTSTRAP, and "make it
 * smaller" and "show something sooner" are different repairs. This is the split that decides which.
 * See {@link StartupTiming}.
 */
  | 'STARTUP_TIMING'
/**
 * What the start downloaded, by category, at three moments. Not a player action.
 * <p>
 * STARTUP_TIMING says how long the download took; this says what was in it. Of roughly 18.8 MB per
 * start, only the 2.4 MB of JavaScript and 1.3 MB of WebAssembly can be weighed in the repository -
 * the models, textures and audio live in the database, and four fifths of a start has therefore
 * never been measured at all. See {@link StartupPayload}.
 */
  | 'STARTUP_PAYLOAD'
/**
 * The base placer appeared on screen. Not a player action at all - the only kind here that the
 * player did not cause - and it is here because the question it answers cannot be asked without it.
 * <p>
 * Placing the starting base is the first thing the game asks of anybody, and 63 of the 95 players
 * who reached a running game and built nothing had reported no interaction of any kind. That number
 * cannot say whether they were shown the placer and ignored it, or never got one.
 */
  | 'PLACER_SHOWN'
/**
 * The player tapped a spot the placer refused - occupied ground, wrong terrain, an enemy too near,
 * outside the allowed area. They reached for the one thing the game wants from them and were told
 * no, which is a different failure from never reaching at all and needs a different repair.
 */
  | 'PLACER_REJECTED'
/**
 * The placer opened while the terrain under the screen centre was not there yet, so it had to be
 * put down on a position computed from the camera rather than picked off the ground.
 * <p>
 * Not a player action, and not in itself a failure - the placer is on screen and usable. It is
 * reported because the state used to be completely silent, and while it was, it cost every base in
 * the Meta webview: nothing positioned the placer at all back then, so it stood at the world origin
 * with its hint bubble attached to it, off screen, retrying once a second forever. Three sessions
 * reported PLACER_SHOWN, waited seventeen to fifty seconds and left without one finger reaching the
 * canvas.
 * <p>
 * Reported once per session like every other kind, though the condition is re-checked each second.
 */
  | 'PLACER_NO_TERRAIN'
/** The placement went through. The base exists from here on. Carries `glb=1` when every glb had
 *  arrived by then, and `unit=0` when the builder it spawns will have no model to be drawn with -
 *  since the start models have a glb of their own (2026-11-13) the two differ. */
  | 'PLACER_CONFIRMED'
  /** A start base dragged outside the start region was put back where the placer opened, camera and
   *  all (2026-10-14). */
  | 'PLACER_BROUGHT_HOME'
  /** The start base's builder was selected by the game, `after=<s>` since the placement (2026-10-16). Not a
   *  SELECT: that one is the player finding the unit. */
  | 'BUILDER_AUTO_SELECTED'
  /** The tip's own bubble was tapped, which acts on its item - see BabylonItemImpl#makePromptTappable. */
  | 'PROMPT_TAP'
  /*
   * The first building, from the button to the ground (2026-10-05). Before these, the placer kinds
   * above were reported by every placer, but the start placer always comes first and the tracker
   * keeps one record per kind, so not one factory placer was ever on record. They now belong to the
   * start base alone.
   *
   * Why it matters: of the players who leave quest 358 ("build a factory"), 45% have selected the
   * builder - as fast as those who pass - and never start the factory. Between the selection and
   * leaving there was no trace at all. Read in order: pressed the button, the placer opened, it was
   * refused, confirmed or closed without a building.
   */
  /** A build button in the item cockpit was pressed, as `type=<itemTypeId>`, with ` blocked=house|
   *  limit|locked|money|queue` when the button refused. */
  | 'BUILD_BUTTON'
  /** A builder's or factory's placer opened. Not a player action - the button was. */
  | 'BUILD_PLACER_SHOWN'
  /** PLACER_REJECTED for a building placer, with the same reason text. */
  | 'BUILD_PLACER_REJECTED'
  /** A building placer built. */
  | 'BUILD_PLACER_CONFIRMED'
  /** A building placer closed without building - cancelled, replaced or the builder lost.
   *  Detail: `type=<id> open=<seconds> by=x|esc|deselect sel=own|resource|enemy|friend|box|none|replaced|other`. */
  | 'BUILD_PLACER_ABANDONED'
  /** The server refused a placed building (the ground does not fit it), as `type=<itemTypeId>`.
   *  Not a player action - the placement was. */
  | 'BUILD_REJECTED'
  /** The unload button pressed on the sailing quest, answered with "sail to the coast first"
   *  instead of the placer (TipGuide#holdsUnload, 2026-11-13). */
  | 'UNLOAD_HELD'
/** The camera kinds name the input, not the effect. "The camera moved" is true on a desktop too
 *  and always has been, so it cannot answer whether the touch gesture was discovered. */
  | 'CAMERA_PAN_TOUCH'
  | 'CAMERA_PINCH'
  | 'CAMERA_KEYBOARD'
  | 'CAMERA_WHEEL'
  /** A tap or click on the minimap that moved the camera there; `blocked=start` when it did not, because
   *  the start placer was open (2026-10-14). */
  | 'MINIMAP_JUMP'
  /** A drag on the minimap that moved the map itself, not the camera (2026-12-11). */
  | 'MINIMAP_PAN'
  /** A zoom on the minimap: `input=pinch`, `input=wheel` or `input=button` (2026-12-11). */
  | 'MINIMAP_ZOOM'
  /** The phone's corner map made big by a tap on it (2026-12-13). */
  | 'MINIMAP_EXPAND'
  /** A shortcut button beside the minimap: `target=base|quest|selection|attack|overview` (2026-12-13). */
  | 'MINIMAP_NAV'
  /** A tap on the quest line or the quest panel's "go there" button, which takes the camera to the
   *  quest's target (2026-09-30). `target=none` when there was nowhere to go. */
  | 'QUEST_JUMP'
  /** The "all" button beside a unit chip: every own unit of the category selected at once
   *  (2026-09-30). `category=attack` is the group quest 379 asks for. */
  | 'SELECT_ALL'
  /** The camera travelled to the quest's region before the build placer opened (quest 386, 2026-10-02).
   *  Not a player action: the game moved the camera. */
  | 'BUILD_CAMERA_FLIGHT'
  /** A tap or click on the "go there" chip beside the tip's out-of-view arrow (2026-09-25). */
  | 'ARROW_JUMP'
  /** The camera went along with an order, `kind=move|attack|...` (2026-10-14, OrderFollowService).
   *  Not a player action: the game moved the camera. */
  | 'ORDER_FOLLOW'
  /** The player moved the camera during such a follow and so ended it, `kind=<order> after=0-2|3-9|10+`
   *  seconds. Taken over at once, again and again, would say the follow is in the way. */
  | 'ORDER_FOLLOW_TAKEOVER'
  /** After following a harvester out of the factory, the camera flew back to the selection - the
   *  factory the next quest's button is on, `kind=autoHarvest` (2026-11-19). Not a player action. */
  | 'ORDER_FOLLOW_RETURN'
  /** The "sell everything there" button of a region-clearing quest - the phone's quest line or the quest panel, `count=<items> from=strip|panel` (2026-10-14; until 2026-11-15 also `from=card`). */
  | 'CLEAR_REGION_SOLD'
  /** The card offering that sale was closed without selling (until 2026-11-15, when the card gave way to the automatic sale). */
  | 'CLEAR_REGION_CARD_CLOSED'
  /** The game sold what was left in the region by itself, `count=<items>` (2026-11-15, ClearRegionService). Not a player action. */
  | 'CLEAR_REGION_AUTO_SOLD'
  /** The image-based lighting (.env) did not load, `attempt=<n> error=<message>|timeout=30s|throw=<e>`; it is retried up to 5 times. Without it metal units are drawn black (2026-11-17). Not a player action. */
  | 'ENV_FAILED'
  /** A retry of the .env brought the lighting back, `attempt=<n> ms=<duration of that attempt>` (2026-11-17). */
  | 'ENV_RECOVERED'
  /** A unit or building was picked. On a phone this can only come from a tap: the marquee ignores
   *  touch pointers and there is no keyboard, so it doubles as proof the tap path works. */
  | 'SELECT'
  /** An order was actually issued - move, attack, harvest, load, finalize build. Selecting without
   *  ever commanding is a different defect from never selecting, and the two look identical in
   *  every other record we keep. */
  | 'COMMAND'
  /** Which order it was, as `kind=move|attack|harvest|finalize|load|pickBox`, each kind once
   *  (2026-10-05). Its own kind so COMMAND keeps its one detail-less row per session. Asked because
   *  the players who select the builder at quest 358 and never build issue orders anyway - a tap on
   *  the ground with the builder selected drives it away instead of building. */
  | 'ORDER'
  /*
   * The three below are one funnel of their own: found the box, filled it, used what was in it.
   * They are separate kinds rather than a detail on SELECT and COMMAND on purpose - those two
   * carry the in-game funnel and their row shape has to stay comparable backwards.
   *
   * Why they exist: nothing in the game ever teaches group selection. SelectTipTask points at one
   * unit found by item type, and no step of the quest chain asks for a second. Quest 379 needs one
   * anyway - a single viper is out-ranged by the tesla guarding the way (range 10 against 15) and
   * dies before it fires, while three kill it in two seconds. Measured on PROD over 21 days: the 52
   * players who failed that quest killed 2403 teslas, lost 193 vipers, and destroyed not one
   * refinery. Whether any of them ever drew a box was not recorded anywhere.
   */
  /** The icon bar armed the selection box. The player found the mode; nothing says it worked. */
  | 'SELECTION_BOX_ARMED'
  /** More than one own unit ended up selected, however it was done. */
  | 'SELECT_GROUP'
  /** An order went to more than one unit - the only one of the three that is worth anything on
   *  its own, because a group that is never commanded is a group that was made by accident. */
  | 'COMMAND_GROUP'
  /**
   * What the group tip decided, as `state=asked` or `state=skipped`. Not a player action - the
   * game asking, or declining to ask - but without it the three kinds above cannot be read: a
   * session with no group in it looks the same whether the tip taught one and was ignored or
   * never opened its mouth. The skip has no other record at all, because a task that succeeds at
   * once never waits long enough for the stall watchdog to look at it.
   */
  | 'GROUP_TIP'
  /*
   * The tech tree, in the two halves that answer different questions. Only six of the seventeen
   * levels on planet 117 allow anything the one before did not, and one of those is level 6,
   * where the dockyard appears - the building quest 386 asks for and 66% of the players who
   * reach it never build.
   */
  /** A level allowed something new and the tech tree was marked. The game offering, not the player. */
  | 'TECH_TREE_OFFERED'
  /** The player opened it while it was marked. Only then - otherwise this would count how often
   *  the tech tree is opened, which is a different question from whether the mark worked. */
  | 'TECH_TREE_OPENED'
  /*
   * The gap between a finished start and the first thing the player is asked to do.
   *
   * The startup tasks stop at RUN_GAME. After that the scene chain runs, and one of its scenes
   * carries the base placer. Five sessions a day report every startup task complete, no engine
   * error, and are never shown the placer - and they are indistinguishable from a working session
   * on every field that exists today, because the whole stretch is unmeasured.
   *
   * Two kinds rather than one with a detail: the tracker keeps one record per kind per session,
   * so as details only the first stage would ever be stored, and which stage is MISSING is the
   * entire question.
   */
  /** GameUiControl.start() ran, with `mode=MASTER` or `mode=SLAVE`. Absent means the start never
   *  got that far, whatever the startup tasks claim. */
  | 'GAME_START'
  /** The first scene actually ran. In SLAVE mode start() returns without one and the chain waits
   *  for the initial synchronisation, so GAME_START without this is a wait that never ended. */
  | 'SCENE_FIRST'
  /** Every glb has landed - `failed=N` if some never will. Its millisSincePageLoad is the moment
   *  the builder of the start base can be drawn at all; see BabylonModelService#reportModelsReady. */
  | 'MODELS_READY'
  /**
   * A tip was on screen and nobody answered it - carrying which quest and which task, as
   * `quest=358 task=SELECT`.
   *
   * Measured on PROD over seven days: of the 286 players who lose quest 358, 234 never create a
   * single item and are gone a median of 15 seconds after the quest appears, while the median
   * player who passes it has not started building until 18. Only 36 of those 234 leave any trace
   * in tip_stall, and they cannot: that watchdog reports after 30 seconds of waiting, so half the
   * largest single loss in the chain sits below its resolution.
   *
   * Deliberately not a shorter STALL_MILLIS. That threshold is 30 seconds because a false stall
   * blames a tip that works, and the series is compared backwards across releases. This asks a
   * different question - not "did the task finish" but "was anybody there at all" - and a player
   * who is reading, scrolling or hunting for a button answers it without finishing anything.
   */
  | 'TIP_COLD'
/**
 * A chat reel (ChatService.reel): the player tapped the Instagram button and the reel's embed
 * opened, closed it again with the X or a tap beside it, touched something inside the embed (focus
 * went into Instagram's frame: play, like, the profile ...), and the page went to the background
 * while the reel was open - in an app's browser that is Instagram itself taking over - and came
 * back. LEFT without RETURNED in a session is a player we lost to Instagram. The detail is the
 * reel's shortcode.
 */
  | 'REEL_OPENED'
  | 'REEL_CLOSED'
  | 'REEL_TOUCHED'
  | 'REEL_LEFT'
  | 'REEL_RETURNED'
/**
 * The chat. OPENED: the chat icon of the phone layout was tapped open, `unread=yes|no` for whether
 * its dot said there was something new - on a desktop the chat is always in view and this never
 * comes. SENT: the player's own message went out, phone or desktop. Measured from 2026-11-25: the
 * chat was full of the planet's announcements, and the players who said "hi" into it got no answer,
 * but whether anybody opened it at all was not known.
 */
  | 'CHAT_OPENED'
  | 'CHAT_SENT'
/**
 * Signs over units (EmoteService). SENT: the player showed one, `emote=WAVE,from=button|reply`.
 * SEEN: another player's sign appeared on a unit in this player's view, `emote=...` (`,reply`
 * when it answered somebody). REPLY_OFFERED: "X waves at you - wave back" was put in front of
 * the player. Measured from 2026-11-25, to see whether a met person keeps a new player playing.
 */
  | 'EMOTE_SENT'
  | 'EMOTE_SEEN'
  | 'EMOTE_REPLY_OFFERED'
/**
 * Greetings from the community ticker (CheerService), measured from 2026-11-27. SENT: the player
 * greeted somebody, `emote=WAVE|GG,from=ticker|reply`. SEEN: a greeting reached this player,
 * `emote=...,reply=yes|no,bonus=yes|no`. ISLAND_GOAL_SHOWN: the island goal was on screen.
 */
  | 'CHEER_SENT'
  | 'CHEER_SEEN'
  | 'ISLAND_GOAL_SHOWN';

/**
 * How a group size is reported. Bucketed rather than exact: {@link
 * FirstInteractionTrackerService#MAX_PER_KIND} allows five distinct details per kind and per
 * session, and a player who selects two, then three, then five units would spend that on counting
 * instead of on the question, which is whether a group was formed at all and whether it was the
 * three the quest asks for.
 */
export function groupSizeDetail(count: number): string {
  return 'units=' + (count >= 4 ? '4plus' : String(count));
}

@Injectable({
  providedIn: 'root'
})
export class FirstInteractionTrackerService {
  private readonly trackerControllerImplClient: TrackerControllerImplClient;
  /**
   * What has already been sent for this page: a kind on its own, or a kind and its detail where
   * there is one. The camera moves on every frame while a finger is down, so reporting each
   * occurrence would be a firehose - and every question asked of the interaction kinds is "did it
   * happen at all, and how long did it take".
   * <p>
   * Keying on the detail as well exists for ENGINE_ERROR, where the reasons differ and the second
   * one is not a repeat of the first. {@link #MAX_PER_KIND} keeps that from becoming the firehose
   * this set was built to prevent: a broken tick repeats every tick, and after a handful of
   * distinct reasons nothing new is being learned.
   */
  private readonly reported = new Set<string>();
  private readonly countPerKind = new Map<InteractionKind, number>();
  private static readonly MAX_PER_KIND = 5;
  /**
   * When the player last did something, as opposed to when the game last reached a milestone.
   *
   * Stamped on every call rather than on every record, which is the point: the set above answers
   * "did this ever happen", and this answers "is anybody there right now". The two questions need
   * different memories - a player who has already moved the camera once reports nothing further
   * however much they move it, and reporting nothing is exactly what being gone looks like.
   */
  private lastPlayerActionAt = 0;
  /**
   * Which kinds are the player. The rest are the game reaching a milestone - the placer opening,
   * the client naming its build, the start passing a stage - and counting those as presence would
   * make an empty session look occupied.
   */
  private static readonly PLAYER_KINDS: ReadonlySet<string> = new Set<InteractionKind>([
    'POINTER_DOWN', 'POINTER_DOWN_PAGE', 'CAMERA_PAN_TOUCH', 'CAMERA_PINCH', 'CAMERA_KEYBOARD',
    'CAMERA_WHEEL', 'MINIMAP_JUMP', 'MINIMAP_PAN', 'MINIMAP_ZOOM', 'MINIMAP_EXPAND', 'MINIMAP_NAV', 'ARROW_JUMP', 'QUEST_JUMP', 'SELECT_ALL', 'SELECT', 'COMMAND', 'SELECT_GROUP', 'COMMAND_GROUP', 'SELECTION_BOX_ARMED',
    'PLACER_CONFIRMED', 'PLACER_REJECTED', 'TECH_TREE_OPENED', 'ORDER', 'BUILD_BUTTON',
    'BUILD_PLACER_REJECTED', 'BUILD_PLACER_CONFIRMED', 'CLEAR_REGION_SOLD', 'CLEAR_REGION_CARD_CLOSED', 'PROMPT_TAP', 'UNLOAD_HELD']);

  /** When the player last did anything at all, or 0 if they never have. */
  public get lastPlayerAction(): number {
    return this.lastPlayerActionAt;
  }

  constructor(httpClient: HttpClient) {
    this.trackerControllerImplClient = new TrackerControllerImplClient(
      TypescriptGenerator.generateHttpClientAdapter(httpClient));
  }

  /**
   * @param detail optional `name=value` pairs describing the circumstances, for the kinds whose
   *        existence is not the whole answer. See {@link FirstInteractionJson#detail}.
   */
  public report(kind: InteractionKind, detail?: string): void {
    // Before the dedupe below, deliberately: presence is the repeats, and the repeats are exactly
    // what that dedupe throws away.
    if (FirstInteractionTrackerService.PLAYER_KINDS.has(kind)) {
      this.lastPlayerActionAt = Date.now();
    }
    const key = detail ? kind + '|' + detail : kind;
    if (this.reported.has(key)) {
      return;
    }
    const seen = this.countPerKind.get(kind) ?? 0;
    if (seen >= FirstInteractionTrackerService.MAX_PER_KIND) {
      return;
    }
    this.reported.add(key);
    this.countPerKind.set(kind, seen + 1);
    const global = window as any;
    const gameSessionUuid = global.RAZ_gameSessionUuid;
    if (!gameSessionUuid) {
      // Without it the record cannot be told apart by device, which is the whole point - the
      // userAgent lives on the PAGE_LOADED startup task and is keyed by the game session.
      return;
    }
    const pageLoadedAt = global.RAZ_pageLoadedAt;
    this.trackerControllerImplClient.firstInteraction({
      gameSessionUuid,
      kind,
      detail: detail ?? null,
      millisSincePageLoad: pageLoadedAt ? Date.now() - pageLoadedAt : null
    } as unknown as FirstInteractionJson)
      // Telemetry must never surface as a broken game.
      .catch(error => console.warn('FirstInteractionTrackerService', error));
  }
}
