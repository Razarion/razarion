import {Injectable} from '@angular/core';
import {BaseItemType, Diplomacy, TerrainType} from '../gwtangular/GwtAngularFacade';
import {BabylonRenderServiceAccessImpl} from './renderer/babylon-render-service-access-impl.service';
import {SelectionService} from './selection.service';
import {GwtAngularService} from '../gwtangular/GwtAngularService';
import {FirstInteractionTrackerService} from './tracking/first-interaction-tracker.service';
import {GwtHelper} from '../gwtangular/GwtHelper';
import {GwtInstance} from '../gwtangular/GwtInstance';
import {biggestGroup, focusUnit} from './unit-focus';

// 'other' is the catch-all: every own item not covered by the typed groups above (buildings and any
// unit without a builder/factory/harvester role or a weapon), so the navigation can still reach them.
export type SelectionShortcutCategory = 'builder' | 'factory' | 'harvester' | 'attack' | 'other';

interface OwnItemRecord {
  category: SelectionShortcutCategory;
  baseItemTypeId: number;
  x: number;
  y: number;
}

interface OwnEntry {
  id: number;
  x: number;
  y: number;
  itemTypeId?: number;
}

/** How a category presents itself. Icon and wording included, so the two layouts cannot drift. */
export interface SelectionShortcutCategoryInfo {
  id: SelectionShortcutCategory;
  icon: string;
  tooltip: string;
}

@Injectable({providedIn: 'root'})
export class SelectionShortcutsService {
  /**
   * The categories in display order, shared by the desktop cockpit grid and the phone's navigation
   * column. The desktop grid fills row-major into three columns:
   *   row 1: builder | factory | building(other)
   *   row 2: harvester | attack | deselect
   * where the deselect button is rendered separately as the sixth cell. The phone stacks the same
   * five entries into a column and keeps deselect in the icon bar.
   */
  readonly categories: readonly SelectionShortcutCategoryInfo[] = [
    {id: 'builder', icon: 'pi pi-wrench', tooltip: 'Next builder'},
    {id: 'factory', icon: 'pi pi-cog', tooltip: 'Next factory'},
    {id: 'other', icon: 'pi pi-building', tooltip: 'Next building / other'},
    {id: 'harvester', icon: 'pi pi-truck', tooltip: 'Next harvester'},
    {id: 'attack', icon: 'pi pi-bolt', tooltip: 'Next attack unit'},
  ];

  // Last unit id cycled per category so the next click advances to a stable "next". Tracking by
  // id (not index) keeps cycling consistent when units are produced, destroyed, or move in/out
  // of the rendered set between clicks.
  private lastCycledIds: Record<SelectionShortcutCategory, number | null> = {
    builder: null,
    factory: null,
    harvester: null,
    attack: null,
    other: null
  };
  // BaseItemType ids we've ever seen as own units. Grows monotonically: entries are NOT removed
  // when units are view-culled, so getMyItemCount() returns correct server-side totals even when
  // most units of a type are no longer in babylonBaseItems (e.g. after the camera jumps to one
  // attack unit, all the others elsewhere on the map disappear from babylonBaseItems).
  private knownTypeIds: Record<SelectionShortcutCategory, Set<number>> = {
    builder: new Set(),
    factory: new Set(),
    harvester: new Set(),
    attack: new Set(),
    other: new Set()
  };
  // Last known position per own unit id. Lets cycle() reach off-screen units that are no longer
  // in babylonBaseItems — without this the cycle gets stuck on the few units in the current
  // viewport (especially noticeable when own units are spread across multiple bases).
  private ownItemCache: Map<number, OwnItemRecord> = new Map();
  // Pending selection id for items that aren't yet in babylonBaseItems when the camera jumps
  // to an off-screen unit. Cleared once the item appears and gets selected, or after a short
  // grace window if the server hasn't re-sent the unit yet.
  private pendingSelectionTimeout: ReturnType<typeof setTimeout> | null = null;
  // Type-id discovery from the static game config runs once when itemTypeService is ready,
  // so getCount() returns correct totals from the start — without waiting until a unit of that
  // category has shown up in the viewport.
  private allTypesPopulated = false;
  // The counts of all categories, worked out together and kept for COUNT_CACHE_MILLIS - see getCount()
  private cachedCounts: Record<SelectionShortcutCategory, number> | null = null;
  private cachedCountsAt = 0;
  private static readonly COUNT_CACHE_MILLIS = 100;
  /** The item types that live on the water, see selectAll(). */
  private readonly waterTypeIds = new Set<number>();
  /** What selectAll() took last, so the next press can take the other kind. */
  private lastSelectAll: { category: SelectionShortcutCategory, water: boolean, at: number } | null = null;
  /** A second press of selectAll() within this takes the other of land and water units. */
  private static readonly SELECT_ALL_SWITCH_MILLIS = 3000;
  /** A press this soon after the last is a double tap, not a wish for the other kind. */
  private static readonly SELECT_ALL_DOUBLE_TAP_MILLIS = 400;

  constructor(
    private rendererService: BabylonRenderServiceAccessImpl,
    private selectionService: SelectionService,
    private gwtAngularService: GwtAngularService,
    private firstInteractionTracker: FirstInteractionTrackerService
  ) {
  }

  getCount(category: SelectionShortcutCategory): number {
    // Count from the exact same set cycle() walks (selectable own units only). Using
    // getMyItemCount() here would inflate the badge with spawning/contained units that are never
    // rendered, so the button would look active but a click could land on a non-selectable entry.
    //
    // The chips ask two or three times per category on every change detection run, and each
    // answer fetched all own units over the engine bridge, filtered and sorted them: ten bridge
    // calls a run, the costliest template on a phone (2026-10-12). The counts only change with a
    // tick, so all categories are counted together and kept for a tenth of a second.
    const now = performance.now();
    if (!this.cachedCounts || now - this.cachedCountsAt > SelectionShortcutsService.COUNT_CACHE_MILLIS) {
      this.ensureKnownTypesPopulated();
      const counts: Record<SelectionShortcutCategory, number> = {builder: 0, factory: 0, harvester: 0, attack: 0, other: 0};
      const categories = Object.keys(counts) as SelectionShortcutCategory[];
      const all = this.ownTickInfos();
      for (const c of categories) {
        counts[c] = all
          ? all.filter(info => this.knownTypeIds[c].has(info.itemTypeId)).length
          : this.collectOwnEntriesForCategory(c).length;
      }
      this.cachedCounts = counts;
      this.cachedCountsAt = now;
    }
    return this.cachedCounts[category];
  }

  private ensureKnownTypesPopulated(): void {
    if (this.allTypesPopulated) {
      return;
    }
    const facade = this.gwtAngularService.gwtAngularFacade;
    if (!facade?.itemTypeService || typeof facade.itemTypeService.getAllBaseItemTypes !== 'function') {
      return;
    }
    const allTypes = facade.itemTypeService.getAllBaseItemTypes();
    if (!allTypes || allTypes.length === 0) {
      // StaticGameConfig may not be loaded yet on first cockpit render — leave the flag unset
      // so we retry on the next getCount() call.
      return;
    }
    allTypes.forEach(type => {
      const typeId = type.getId();
      if (this.isWaterType(type)) this.waterTypeIds.add(typeId);
      const isBuilder = type.getBuilderType() != null;
      const isFactory = type.getFactoryType() != null;
      const isHarvester = type.getHarvesterType() != null;
      const isAttack = this.isAttackType(type);
      if (isBuilder) this.knownTypeIds.builder.add(typeId);
      if (isFactory) this.knownTypeIds.factory.add(typeId);
      if (isHarvester) this.knownTypeIds.harvester.add(typeId);
      if (isAttack) this.knownTypeIds.attack.add(typeId);
      if (!isBuilder && !isFactory && !isHarvester && !isAttack) this.knownTypeIds.other.add(typeId);
    });
    this.allTypesPopulated = true;
  }

  // The attack group covers every mobile armed unit (Viper, attack ships, ...). Mirrors how the
  // factory group matches any FactoryType (covering both Factory and the Dockyard/harbor): match by
  // capability — a movable unit carrying a weapon — instead of a single hard-coded internal name.
  // The movable check keeps stationary armed defences out of the navigation cycle.
  private isAttackType(type: BaseItemType): boolean {
    return type.getWeaponType() != null && type.getPhysicalAreaConfig().fulfilledMovable();
  }

  private isWaterType(type: BaseItemType): boolean {
    return GwtHelper.gwtIssueStringEnum(type.getPhysicalAreaConfig().getTerrainType(), TerrainType) === TerrainType.WATER;
  }

  // True when anything (own units or another player's item) is currently selected — used to enable
  // the deselect button.
  hasSelection(): boolean {
    return this.selectionService.hasOwnSelection() || this.selectionService.getSelectedOtherId() !== null;
  }

  deselect(): void {
    if (this.pendingSelectionTimeout !== null) {
      clearTimeout(this.pendingSelectionTimeout);
      this.pendingSelectionTimeout = null;
    }
    this.selectionService.clearSelection();
  }

  cycle(category: SelectionShortcutCategory): void {
    this.ensureKnownTypesPopulated();
    const entries = this.collectOwnEntriesForCategory(category);
    if (entries.length === 0) {
      return;
    }
    const lastId = this.lastCycledIds[category];
    let nextIdx = 0;
    if (lastId !== null) {
      const lastIdxInEntries = entries.findIndex(e => e.id === lastId);
      nextIdx = lastIdxInEntries >= 0 ? (lastIdxInEntries + 1) % entries.length : 0;
    }
    const next = entries[nextIdx];
    this.lastCycledIds[category] = next.id;

    this.rendererService.setViewFieldCenter(next.x, next.y);

    if (this.pendingSelectionTimeout !== null) {
      clearTimeout(this.pendingSelectionTimeout);
      this.pendingSelectionTimeout = null;
    }
    if (!this.trySelectById(next.id)) {
      // The unit isn't in babylonBaseItems yet — after the view-field change the worker has to
      // re-send it and the renderer has to create it. A single retry can be too short on a big jump
      // or under load, so retry a few times over a short window until the item shows up.
      this.schedulePendingSelection(next.id, 0);
    }
  }

  /**
   * Every own unit of the category in the hand at once - for the attack units, the group quest 379
   * asks for. The box that does this on a phone was found but not worked: of the players who armed
   * it, three in four never caught more than one unit (2026-09-16), and 65 group stalls on 379 in a
   * week resolved 6 times (2026-09-30). One tap cannot miss.
   * <p>
   * The units the camera does not show are selected by id - orders go by id, and the renderer
   * highlights them when they come into view.
   * <p>
   * Land or water units, not both: an order on land sent the Hydras on the lake off as well, to
   * whatever shore was nearest, and the player saw neither them nor where they went (Hawk-36, phone,
   * 2026-12-13). The kind in the picture is taken, see waterWanted(); a second press within
   * SELECT_ALL_SWITCH_MILLIS takes the other.
   * <p>
   * The camera stays while one of the units is in the picture. Otherwise it goes onto a unit, never
   * to a middle between them, see focusUnit().
   * <p>
   * Until 2026-11-27 only rendered units could be taken: the camera went to the middle and after
   * 1.2 s the selection took what had arrived. On 379 the Viper of quest 364 still stands at the
   * Extractor it destroyed for 365, ~70 m from the two new ones at the factory, and stayed out of
   * view: 184 of 327 players attacked the Tesla with two of their three Vipers, and 63 of those lost
   * both (with three: 5 of 112).
   */
  selectAll(category: SelectionShortcutCategory): void {
    this.ensureKnownTypesPopulated();
    const all = this.collectOwnEntriesForCategory(category);
    if (all.length === 0) {
      return;
    }
    const water = this.waterWanted(category, all);
    this.lastSelectAll = {category, water, at: Date.now()};
    const entries = all.filter(entry => this.isWater(entry) === water);
    this.firstInteractionTracker.report('SELECT_ALL', 'category=' + category + (water ? ' terrain=water' : ''));
    if (this.pendingSelectionTimeout !== null) {
      clearTimeout(this.pendingSelectionTimeout);
      this.pendingSelectionTimeout = null;
    }
    const wanted = new Set(entries.map(entry => entry.id));
    const found = this.rendererService.getBabylonBaseItemsByDiplomacy(Diplomacy.OWN).filter(item => wanted.has(item.getId()));
    if (!entries.some(entry => this.inView(entry))) {
      const unit = focusUnit(entries, this.viewCenter())!;
      this.rendererService.setViewFieldCenter(unit.x, unit.y);
    }
    if (found.length === entries.length) {
      this.selectionService.selectOwnItems(found);
      return;
    }
    const unrendered = this.unrenderedUnits(entries, found.map(item => item.getId()));
    if (unrendered.length === 0 && found.length === 0) {
      return;
    }
    this.selectionService.selectOwnItems(found, false, {
      units: unrendered,
      alive: () => {
        const all = this.ownTickInfos();
        return all ? new Set(all.map(info => info.id)) : null;
      }
    });
  }

  /**
   * Whether selectAll() takes the water units: the other kind than last time on a second press,
   * else the kind with more units in the picture, else the one with the biggest group. Land on a tie.
   */
  private waterWanted(category: SelectionShortcutCategory, entries: OwnEntry[]): boolean {
    const onWater = entries.filter(entry => this.isWater(entry));
    const onLand = entries.filter(entry => !this.isWater(entry));
    if (onWater.length === 0 || onLand.length === 0) {
      return onLand.length === 0;
    }
    const last = this.lastSelectAll;
    const since = last && last.category === category ? Date.now() - last.at : Number.POSITIVE_INFINITY;
    if (last && since < SelectionShortcutsService.SELECT_ALL_SWITCH_MILLIS) {
      return since < SelectionShortcutsService.SELECT_ALL_DOUBLE_TAP_MILLIS ? last.water : !last.water;
    }
    const waterInView = onWater.filter(entry => this.inView(entry)).length;
    const landInView = onLand.filter(entry => this.inView(entry)).length;
    if (waterInView + landInView > 0) {
      return waterInView > landInView;
    }
    return biggestGroup(onWater, null).length > biggestGroup(onLand, null).length;
  }

  private isWater(entry: OwnEntry): boolean {
    return entry.itemTypeId != null && this.waterTypeIds.has(entry.itemTypeId);
  }

  private inView(point: { x: number, y: number }): boolean {
    return !!this.rendererService.getCurrentViewField()?.contains(GwtInstance.newDecimalPosition(point.x, point.y));
  }

  private viewCenter(): { x: number, y: number } | null {
    const center = this.rendererService.getCurrentViewField()?.getScreenCenter();
    return center ? {x: center.getX(), y: center.getY()} : null;
  }

  /**
   * The entries not among `renderedIds`, with their type - only from the engine's list of own units:
   * the fallback list is what the renderer once showed, and a unit in it may be long dead.
   */
  private unrenderedUnits(entries: { id: number, itemTypeId?: number }[], renderedIds: number[]): { id: number, type: BaseItemType }[] {
    const itemTypeService = this.gwtAngularService.gwtAngularFacade?.itemTypeService;
    if (!this.ownTickInfos() || !itemTypeService) {
      return [];
    }
    const rendered = new Set(renderedIds);
    const units: { id: number, type: BaseItemType }[] = [];
    for (const entry of entries) {
      if (rendered.has(entry.id) || entry.itemTypeId == null) {
        continue;
      }
      const type = itemTypeService.getBaseItemTypeAngular(entry.itemTypeId);
      if (type) {
        units.push({id: entry.id, type});
      }
    }
    return units;
  }

  private static readonly PENDING_SELECTION_MAX_ATTEMPTS = 8;
  private static readonly PENDING_SELECTION_INTERVAL_MS = 150;

  private schedulePendingSelection(id: number, attempt: number): void {
    this.pendingSelectionTimeout = setTimeout(() => {
      this.pendingSelectionTimeout = null;
      if (this.trySelectById(id)) {
        return;
      }
      if (attempt + 1 < SelectionShortcutsService.PENDING_SELECTION_MAX_ATTEMPTS) {
        this.schedulePendingSelection(id, attempt + 1);
      }
    }, SelectionShortcutsService.PENDING_SELECTION_INTERVAL_MS);
  }

  // Fetches all own units from the server-aware API (not view-culled) and filters by category.
  // Falls back to the visible-items cache if the server-side method isn't available yet (older
  // WASM, or facade not ready).
  /** All own units from the engine, or null where it has none to give (then the visible ones count). */
  private ownTickInfos(): { id: number, itemTypeId: number, x: number, y: number }[] | null {
    const facade = this.gwtAngularService.gwtAngularFacade;
    if (facade?.baseItemUiService && typeof facade.baseItemUiService.getMyOwnSyncItemTickInfos === 'function') {
      const all = facade.baseItemUiService.getMyOwnSyncItemTickInfos();
      if (all && all.length > 0) {
        return all;
      }
    }
    return null;
  }

  private collectOwnEntriesForCategory(category: SelectionShortcutCategory): OwnEntry[] {
    const all = this.ownTickInfos();
    if (all) {
      const typeIds = this.knownTypeIds[category];
      return all
        .filter(info => typeIds.has(info.itemTypeId))
        .map(info => ({id: info.id, x: info.x, y: info.y, itemTypeId: info.itemTypeId}))
        .sort((a, b) => a.id - b.id);
    }
    // Fallback: only visible items
    this.updateOwnItemCache();
    return Array.from(this.ownItemCache.entries())
      .filter(([, record]) => record.category === category)
      .sort((a, b) => a[0] - b[0])
      .map(([id, record]) => ({id, x: record.x, y: record.y, itemTypeId: record.baseItemTypeId}));
  }

  private updateOwnItemCache(): void {
    const own = this.rendererService.getBabylonBaseItemsByDiplomacy(Diplomacy.OWN);
    own.forEach(item => {
      const type = item.getBaseItemType();
      let category: SelectionShortcutCategory;
      if (type.getBuilderType() != null) {
        category = 'builder';
      } else if (type.getFactoryType() != null) {
        category = 'factory';
      } else if (type.getHarvesterType() != null) {
        category = 'harvester';
      } else if (this.isAttackType(type)) {
        category = 'attack';
      } else {
        category = 'other';
      }
      const typeId = type.getId();
      this.knownTypeIds[category].add(typeId);
      const pos = item.getPosition();
      if (pos) {
        this.ownItemCache.set(item.getId(), {
          category,
          baseItemTypeId: typeId,
          x: pos.getX(),
          y: pos.getY()
        });
      }
    });
  }

  private trySelectById(id: number): boolean {
    const ownItems = this.rendererService.getBabylonBaseItemsByDiplomacy(Diplomacy.OWN);
    const item = ownItems.find(i => i.getId() === id);
    if (item) {
      this.selectionService.selectOwnItems([item]);
      return true;
    }
    return false;
  }
}
