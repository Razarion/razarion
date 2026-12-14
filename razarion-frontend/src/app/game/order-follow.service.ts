import {Injectable, NgZone} from '@angular/core';
import {ActionService, OrderNote} from './action.service';
import {BabylonRenderServiceAccessImpl} from './renderer/babylon-render-service-access-impl.service';
import {GwtAngularService} from '../gwtangular/GwtAngularService';
import {TipItemState} from '../gwtangular/GwtAngularFacade';
import {TipService} from './tip/tip.service';
import {SelectionService} from './selection.service';
import {FirstInteractionTrackerService} from './tracking/first-interaction-tracker.service';
import {GwtInstance} from '../gwtangular/GwtInstance';

interface Point {
  x: number;
  y: number;
}

interface Follow {
  order: OrderNote;
  startedAt: number;
  /** Where the order goes, tracked while it is an item the engine reports (a base item). */
  target: Point | null;
  /** Whether the target is an item that can disappear (attacked, loaded into, finished). */
  targetTracked: boolean;
  targetGoneAt: number | null;
  idleSince: number | null;
  point: Point | null;
  stop: (() => void) | null;
  /** A harvester the server sent out on its own, see watchAutoHarvest. */
  auto: boolean;
  harvestStartedAt: number | null;
  /** The camera went along: this follow moved it, not the player. */
  cameraMoved: boolean;
  /** The player moved the camera during the follow. */
  takenOver: boolean;
  /** The unit whose group the camera keeps to while the units are spread out, see groupCenter(). */
  anchorId: number | null;
}

/**
 * The camera goes along with an order while the quest is guided by a tip: the units on their way,
 * then the units and what they were sent to together.
 * <p>
 * A phone shows a narrow strip of the world, and a player who has never scrolled may not know it can
 * be. Quest 365 sends a Viper at an Extractor; the "go there" chip took the camera to the Extractor,
 * and the player saw the Extractor and shots coming in from the side (reported 2026-10-14). Many
 * phone games never scroll at all.
 * <p>
 * Only while there is a tip - the guided start - and the player always wins: moving the camera ends
 * the follow for this order. It also ends when the units have arrived and stand, when the target is
 * gone, when no unit of the order is left, and with the next order.
 * <p>
 * A harvester out of the factory goes to the nearest crystal by itself (AutoHarvestService on the
 * server), without an order here. The camera goes along with that too, so the player sees what the
 * new unit does: from when it drives off until it has harvested for a moment. The client learns the
 * crystal only once the harvester works on it, so on the way the camera follows the harvester alone.
 * <p>
 * When that is over, the camera goes back to what the player has selected, if the follow took it
 * away from there: the player made the harvester in the factory and still has the factory selected,
 * and the next quest (364, build a Viper) is a button on that factory. Left at the harvester, the
 * player pressed a button for a factory they could not see, and the Viper rolled out off screen
 * (2026-11-19). This only puts back what the follow itself moved; a player who moved the camera,
 * a new order, or nothing selected leaves it where it is.
 * <p>
 * The auto harvest and the way back move the camera only while guided() - a tip is up, or was until
 * the step to the next quest - and the auto harvest only for a harvest tip, see showsHarvest(); the
 * order follow only while a tip is up. Tips that later only
 * offer help rather than guide must keep both shut, so the camera stays the player's.
 */
@Injectable({
  providedIn: 'root'
})
export class OrderFollowService {
  /** How often the units are looked up; the camera eases toward the point every frame in between. */
  private static readonly POLL_MILLIS = 200;
  /** Units closer to their target than this are shown together with it, at the midpoint. */
  private static readonly TOGETHER_DISTANCE = 35;
  /** Units stand at the start until the engine has taken the order up. */
  private static readonly START_GRACE_MILLIS = 2000;
  private static readonly ARRIVED_IDLE_MILLIS = 1500;
  /** The kill, the load or the finished building stays on screen for a moment. */
  private static readonly TARGET_GONE_LINGER_MILLIS = 1500;
  /** A harvester never stands: it is there once it has reached the field. */
  private static readonly HARVEST_ARRIVED_DISTANCE = 12;
  private static readonly MAX_MILLIS = 180000;
  /** How often new harvesters are looked for while a tip is up. */
  private static readonly AUTO_WATCH_MILLIS = 500;
  /** A new harvester that gets busy within this time was sent by the server, not left standing. */
  private static readonly AUTO_START_WINDOW_MILLIS = 3000;
  /** Harvester and crystal stay on screen this long once the harvesting has started. */
  private static readonly AUTO_HARVEST_LINGER_MILLIS = 2000;
  private static readonly AUTO_MAX_MILLIS = 30000;
  /**
   * The moment between two quests, when one has passed and the next has no tip yet, still counts as
   * guided. 359 passes as the harvester leaves the factory and 363 as it starts harvesting: exactly
   * when the harvester is first seen and when its follow ends. Taken as the end of the guidance, the
   * new harvester counted as one that was there before, and the way back to the factory was dropped
   * (phone, 2026-11-19).
   */
  private static readonly QUEST_GAP_MILLIS = 5000;
  private follow: Follow | null = null;
  /** When a tip was last seen up, see guided(). */
  private lastTipActiveAt = Number.NEGATIVE_INFINITY;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Own harvesters already seen; null until the first look while a tip is up. */
  private knownHarvesterIds: Set<number> | null = null;
  /** New harvesters, by when they were first seen, waiting to get busy. */
  private readonly pendingHarvesters = new Map<number, number>();
  /** Units the player gave an order: theirs is followed as an order, not as an auto harvest. */
  private readonly orderedUnitIds = new Set<number>();
  private readonly harvesterTypes = new Map<number, boolean>();

  constructor(private readonly actionService: ActionService,
              private readonly renderService: BabylonRenderServiceAccessImpl,
              private readonly gwtAngularService: GwtAngularService,
              private readonly tipService: TipService,
              private readonly selectionService: SelectionService,
              private readonly tracker: FirstInteractionTrackerService,
              private readonly zone: NgZone) {
    this.actionService.addOrderListener(order => this.onOrder(order));
    this.renderService.setArrowJumpFraming((x, y) => this.frameArrowJump(x, y));
    this.zone.runOutsideAngular(() => setInterval(() => this.watchAutoHarvest(), OrderFollowService.AUTO_WATCH_MILLIS));
  }

  private onOrder(order: OrderNote): void {
    order.unitIds.forEach(id => this.orderedUnitIds.add(id));
    this.end(null);
    if (!this.tipService.isActive()) {
      return;
    }
    const items = this.items(order);
    if (!items) {
      return;
    }
    const tracked = order.targetId !== null && order.kind !== 'harvest' && order.kind !== 'pickBox';
    const target = (tracked ? this.position(items, order.targetId) : null) ?? order.target ?? null;
    const group = groupCenter(this.own(items, order.unitIds), null, target);
    if (!group) {
      return;
    }
    const units = group.center;
    // On screen already, both: nothing to follow.
    if (this.inView(units) && (!target || this.inView(target))) {
      return;
    }
    const follow: Follow = {
      order,
      startedAt: performance.now(),
      target,
      targetTracked: tracked,
      targetGoneAt: null,
      idleSince: null,
      point: this.framePoint(units, target),
      stop: null,
      auto: false,
      harvestStartedAt: null,
      cameraMoved: false,
      takenOver: false,
      anchorId: group.anchorId
    };
    this.follow = follow;
    this.startCamera(follow);
    this.startPolling(follow);
  }

  /**
   * Looks for own harvesters that are new and get busy without an order from the player: the
   * server sent them to a crystal. Only while a tip is up, like the order follow.
   */
  private watchAutoHarvest(): void {
    if (!this.guided()) {
      this.knownHarvesterIds = null;
      this.pendingHarvesters.clear();
      this.orderedUnitIds.clear();
      return;
    }
    const items = this.safeItemStates(-1);
    if (!items) {
      return;
    }
    const harvesters = items.filter(item => item.own && item.buildup >= 1 && this.isHarvester(item.itemTypeId));
    if (this.knownHarvesterIds === null) {
      // The ones already there when the tip came up are not new.
      this.knownHarvesterIds = new Set(harvesters.map(harvester => harvester.id));
      return;
    }
    const now = performance.now();
    for (const harvester of harvesters) {
      if (!this.knownHarvesterIds.has(harvester.id)) {
        this.knownHarvesterIds.add(harvester.id);
        this.pendingHarvesters.set(harvester.id, now);
      }
    }
    for (const [id, seenAt] of [...this.pendingHarvesters]) {
      const harvester = harvesters.find(candidate => candidate.id === id);
      if (!harvester || this.orderedUnitIds.has(id) || now - seenAt > OrderFollowService.AUTO_START_WINDOW_MILLIS) {
        this.pendingHarvesters.delete(id);
      } else if (!harvester.idle) {
        this.pendingHarvesters.delete(id);
        // An order the player gave is followed already, and theirs wins.
        if (!this.follow && this.showsHarvest()) {
          this.startAutoHarvest(harvester);
        }
      }
    }
  }

  private startAutoHarvest(harvester: TipItemState): void {
    const follow: Follow = {
      order: {kind: 'harvest', unitIds: [harvester.id], targetId: null, targetTypeId: null, target: null},
      startedAt: performance.now(),
      target: null,
      targetTracked: false,
      targetGoneAt: null,
      idleSince: null,
      point: {x: harvester.x, y: harvester.y},
      // The camera only comes along once the harvester or its crystal leaves the picture, see pollAuto.
      stop: null,
      auto: true,
      harvestStartedAt: null,
      cameraMoved: false,
      takenOver: false,
      anchorId: null
    };
    this.follow = follow;
    this.startPolling(follow);
  }

  /**
   * A tip is up, or was until a moment ago: the step from one quest to the next, see
   * QUEST_GAP_MILLIS. The one gate for the camera moves that are not the player's own order.
   */
  private guided(): boolean {
    const now = performance.now();
    if (this.tipService.isActive()) {
      this.lastTipActiveAt = now;
      return true;
    }
    return now - this.lastTipActiveAt < OrderFollowService.QUEST_GAP_MILLIS;
  }

  /**
   * The auto harvest is shown for the harvest quest that follows the harvester's own (359 → 363,
   * 489 → 490), or in the step between two quests before the next tip is up. Under any other tip the
   * camera belongs to that tip: in level 9 the radar and power plant of 396 come right after the
   * harvester of 489, and the build tip flies the camera to region 122 before the placer opens - a
   * follow of the harvester broke off that flight, and the flight broke off the follow.
   */
  private showsHarvest(): boolean {
    const kind = this.tipService.tipKind();
    return kind === null || kind === 'HARVEST';
  }

  private startCamera(follow: Follow): void {
    const kind = follow.auto ? 'autoHarvest' : follow.order.kind;
    this.tracker.report('ORDER_FOLLOW', 'kind=' + kind);
    follow.cameraMoved = true;
    follow.stop = this.renderService.followViewFieldCenter(() => follow.point, () => {
      follow.stop = null;
      follow.takenOver = true;
      const seconds = Math.round((performance.now() - follow.startedAt) / 1000);
      this.tracker.report('ORDER_FOLLOW_TAKEOVER', `kind=${kind} after=${seconds < 3 ? '0-2' : seconds < 10 ? '3-9' : '10+'}`);
      this.end(follow);
    });
  }

  private startPolling(follow: Follow): void {
    // The look-ups run outside Angular like the follow itself: they change no template.
    this.timer = this.zone.runOutsideAngular(() => setInterval(() => this.poll(follow), OrderFollowService.POLL_MILLIS));
  }

  private poll(follow: Follow): void {
    if (this.follow !== follow) {
      return;
    }
    const now = performance.now();
    const items = this.items(follow.order);
    const group = items ? groupCenter(this.own(items, follow.order.unitIds), follow.anchorId, follow.target) : null;
    const units = group?.center ?? null;
    if (group) {
      follow.anchorId = group.anchorId;
    }
    if (!items || !units || now - follow.startedAt > (follow.auto ? OrderFollowService.AUTO_MAX_MILLIS : OrderFollowService.MAX_MILLIS)) {
      // No unit of the order left - dead, or loaded into the transporter it was sent to.
      this.end(follow);
      return;
    }
    if (follow.auto) {
      this.pollAuto(follow, items, units, now);
      return;
    }
    if (follow.targetTracked) {
      const target = this.position(items, follow.order.targetId);
      if (target) {
        follow.target = target;
      } else if (follow.targetGoneAt === null) {
        follow.targetGoneAt = now;
      }
    }
    if (follow.targetGoneAt !== null && now - follow.targetGoneAt > OrderFollowService.TARGET_GONE_LINGER_MILLIS) {
      this.end(follow);
      return;
    }
    if (this.arrived(follow, items, units, now)) {
      this.end(follow);
      return;
    }
    follow.point = this.framePoint(units, follow.target);
  }

  /**
   * On the way the harvester alone, then harvester and crystal for AUTO_HARVEST_LINGER_MILLIS. The
   * camera joins only when one of them is out of the picture; a harvester that stops without
   * harvesting (no crystal in reach) ends it.
   */
  private pollAuto(follow: Follow, items: TipItemState[], units: Point, now: number): void {
    if (!this.showsHarvest()) {
      this.end(follow);
      return;
    }
    const harvester = items.find(item => item.own && item.id === follow.order.unitIds[0]);
    if (harvester?.harvesting && harvester.harvestX !== undefined && harvester.harvestY !== undefined) {
      follow.target = {x: harvester.harvestX, y: harvester.harvestY};
      follow.harvestStartedAt ??= now;
    } else if (harvester?.idle && now - follow.startedAt > OrderFollowService.START_GRACE_MILLIS) {
      this.end(follow);
      return;
    }
    if (follow.harvestStartedAt !== null && now - follow.harvestStartedAt > OrderFollowService.AUTO_HARVEST_LINGER_MILLIS) {
      this.end(follow);
      return;
    }
    follow.point = this.framePoint(units, follow.target);
    if (!follow.stop && (!this.inView(units) || (follow.target && !this.inView(follow.target)))) {
      this.startCamera(follow);
    }
  }

  private isHarvester(itemTypeId: number): boolean {
    let harvester = this.harvesterTypes.get(itemTypeId);
    if (harvester === undefined) {
      try {
        harvester = !!this.gwtAngularService.gwtAngularFacade.itemTypeService.getBaseItemTypeAngular(itemTypeId).getHarvesterType();
      } catch (e) {
        // Not ready yet: ask again next time
        return false;
      }
      this.harvesterTypes.set(itemTypeId, harvester);
    }
    return harvester;
  }

  private arrived(follow: Follow, items: TipItemState[], units: Point, now: number): boolean {
    if (now - follow.startedAt < OrderFollowService.START_GRACE_MILLIS) {
      return false;
    }
    if (follow.order.kind === 'harvest') {
      return !!follow.target && distance(units, follow.target) < OrderFollowService.HARVEST_ARRIVED_DISTANCE;
    }
    const ids = new Set(follow.order.unitIds);
    const allIdle = items.filter(item => item.own && ids.has(item.id)).every(item => item.idle);
    if (!allIdle) {
      follow.idleSince = null;
      return false;
    }
    follow.idleSince ??= now;
    return now - follow.idleSince > OrderFollowService.ARRIVED_IDLE_MILLIS;
  }

  private end(follow: Follow | null): void {
    const current = this.follow;
    if (!current || (follow !== null && current !== follow)) {
      return;
    }
    this.follow = null;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    current.stop?.();
    current.stop = null;
    // Ended by itself, not by a new order (end(null)) or by the player taking the camera.
    if (follow !== null && current.auto && current.cameraMoved && !current.takenOver) {
      this.returnToSelection(current);
    }
  }

  /** Back to the selected own units, when they are out of the picture. See the class comment. */
  private returnToSelection(follow: Follow): void {
    if (!this.guided()) {
      return;
    }
    const followed = new Set(follow.order.unitIds);
    const selected = this.selectionService.getSelectedOwnItemIds().filter(id => !followed.has(id));
    if (selected.length === 0) {
      return;
    }
    const items = this.safeItemStates(-1);
    const point = items ? groupCenter(this.own(items, selected), null, null)?.center ?? null : null;
    if (!point || this.inView(point)) {
      return;
    }
    this.tracker.report('ORDER_FOLLOW_RETURN', 'kind=autoHarvest');
    this.renderService.flyViewFieldCenter(point.x, point.y);
  }

  /**
   * The "go there" chip beside a tip's arrow: the picture goes to the target, leaning toward the
   * selected units by at most JUMP_FRAME_MAX_SHIFT so near ones come along. The target stays clear.
   */
  private frameArrowJump(x: number, y: number): Point {
    const target = {x, y};
    const selected = this.selectionService.getSelectedOwnItemIds();
    if (selected.length === 0) {
      return target;
    }
    const items = this.safeItemStates(-1);
    return frameArrowJumpPoint(target, items ? groupCenter(this.own(items, selected), null, target)?.center ?? null : null);
  }

  private framePoint(units: Point, target: Point | null): Point {
    if (target && distance(units, target) < OrderFollowService.TOGETHER_DISTANCE) {
      return midpoint(units, target);
    }
    return units;
  }

  private items(order: OrderNote): TipItemState[] | null {
    // Enemies are only in the snapshot by the type asked for.
    return this.safeItemStates(order.kind === 'attack' ? (order.targetTypeId ?? 0) : -1);
  }

  private safeItemStates(enemyItemTypeId: number): TipItemState[] | null {
    try {
      return this.gwtAngularService.gwtAngularFacade.baseItemUiService.getTipItemStates(enemyItemTypeId);
    } catch (e) {
      return null;
    }
  }

  private own(items: TipItemState[], ids: number[]): TipItemState[] {
    const wanted = new Set(ids);
    return items.filter(item => item.own && wanted.has(item.id));
  }

  private position(items: TipItemState[], id: number | null): Point | null {
    const item = id !== null ? items.find(candidate => candidate.id === id) : undefined;
    return item ? {x: item.x, y: item.y} : null;
  }

  private inView(point: Point): boolean {
    const viewField = this.renderService.getCurrentViewField();
    return !!viewField && viewField.contains(GwtInstance.newDecimalPosition(point.x, point.y));
  }
}

/** The jump to an arrow's target takes the selected units into the picture up to this far away. */
const JUMP_FRAME_DISTANCE = 60;
/**
 * How far the jump may move the picture's centre off the target toward the selected units. The
 * midpoint it used to take was up to 30 m off: on a phone held upright the picture is under 40 m
 * wide, and the target - the builder a quest asks for - ended up under the button strip, where the
 * tip counts it as hidden and keeps the arrow up (phone, 2026-10-18).
 */
const JUMP_FRAME_MAX_SHIFT = 6;

/**
 * Where the "go there" chip puts the picture's centre: on the target, leaning toward the selected
 * units (their centroid, null for none) by at most JUMP_FRAME_MAX_SHIFT. Shared with the tip test
 * bed, so the bed jumps where the game does.
 */
export function frameArrowJumpPoint(target: Point, units: Point | null): Point {
  if (!units) {
    return target;
  }
  const towardUnits = distance(units, target);
  if (towardUnits <= 0 || towardUnits > JUMP_FRAME_DISTANCE) {
    return target;
  }
  const shift = Math.min(towardUnits / 2, JUMP_FRAME_MAX_SHIFT);
  return {
    x: target.x + (units.x - target.x) * shift / towardUnits,
    y: target.y + (units.y - target.y) * shift / towardUnits
  };
}

/**
 * Units within this of the anchor are its group. A phone held upright shows under 40 m across, so a
 * group twice this wide still fits.
 */
const GROUP_RADIUS = 20;

/**
 * Where the camera looks for a set of units: their centre while they stand together, otherwise the
 * centre of one group of them. The plain centre of units far apart is empty ground between them, and
 * the camera went there with Hydras and Badgers spread over the map (phone, 2026-12-11).
 * <p>
 * The group is the one around the anchor, a unit picked once: the one with the most others within
 * GROUP_RADIUS, of those the nearest to the target (null: none), then the lowest id. The anchor stays
 * while it lives, so the camera does not hop between two groups of the same size as they move.
 * Returns null without units, else the centre and the anchor to pass in next time (null while the
 * units stand together). The radius is GROUP_RADIUS unless a caller wants coarser groups.
 */
export function groupCenter(units: { id: number, x: number, y: number }[], anchorId: number | null,
                            target: Point | null, radius: number = GROUP_RADIUS): { center: Point, anchorId: number | null } | null {
  if (units.length === 0) {
    return null;
  }
  const all = centre(units);
  if (units.every(unit => distance(unit, all) <= radius)) {
    return {center: all, anchorId: null};
  }
  let anchor = anchorId !== null ? units.find(unit => unit.id === anchorId) : undefined;
  if (!anchor) {
    const neighbours = (unit: Point) => units.filter(other => distance(unit, other) <= radius).length;
    const toTarget = (unit: Point) => target ? distance(unit, target) : 0;
    anchor = [...units].sort((a, b) => neighbours(b) - neighbours(a) || toTarget(a) - toTarget(b) || a.id - b.id)[0];
  }
  const around = anchor;
  return {center: centre(units.filter(unit => distance(unit, around) <= radius)), anchorId: anchor.id};
}

function centre(points: Point[]): Point {
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length
  };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a: Point, b: Point): Point {
  return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
}
