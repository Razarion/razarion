import { Injectable } from '@angular/core';
import { BabylonItem, BaseItemType, Diplomacy } from '../gwtangular/GwtAngularFacade';
import { BabylonBaseItemImpl } from './renderer/babylon-base-item.impl';
import { BabylonAudioService } from './renderer/babylon-audio.service';
import { FirstInteractionTrackerService, groupSizeDetail } from './tracking/first-interaction-tracker.service';

@Injectable({
  providedIn: 'root'
})
export class SelectionService {
  private selectedOwnItems: BabylonBaseItemImpl[] = [];
  private selectedOwnItemIds = new Set<number>();
  private selectedOwnItemTypes = new Map<number, BaseItemType>();
  private selectedOtherId: number | null = null;
  private selectedOtherDiplomacy: Diplomacy | null = null;
  private selectedOtherItemTypeId: number | null = null;
  private selectedOtherBaseId: number | null = null;
  private selectedOtherItem: BabylonItem | null = null;
  private selectionListeners: (() => void)[] = [];
  private reattachListeners: ((item: BabylonBaseItemImpl) => void)[] = [];
  /**
   * Own units in the selection that were never rendered - picked by id, see selectOwnItems().
   * A unit that was rendered once is watched by the engine when it leaves the view (it reports
   * disposeOutOfViewItem() if it dies out there); one that never was is not, so a dead one would
   * stay in the selection and every order to it would fail on its id. These are checked against
   * the living units instead, until they come into view.
   */
  private unseenOwnIds = new Set<number>();
  private unseenAlive: (() => ReadonlySet<number> | null) | null = null;
  private unseenCheckedAt = 0;
  private static readonly UNSEEN_CHECK_MILLIS = 100;

  constructor(private babylonAudioService: BabylonAudioService,
              private firstInteractionTrackerService: FirstInteractionTrackerService) {
  }

  /**
   * Reported from the two methods that actually put something into the selection, not from
   * fireSelectionChanged(): that also runs on clearSelection(), on a disposed unit and on
   * keepOnlyOfType(), so it would count losing a selection as making one.
   */
  private reportSelected(): void {
    this.firstInteractionTrackerService.report('SELECT');
  }

  /** Counts the times own units were picked - by a tap, a box or a chip - not the other changes. */
  ownSelectionCount = 0;

  /**
   * @param byGame the game picked them, not the player - not counted as a SELECT, which measures
   *               whether players find their units (see StartBuilderSelectService).
   * @param unrendered own units selected by id alone, because the camera does not show them - they
   *               take orders like the others and are highlighted once they come into view. With
   *               them goes `alive`: the ids of the living own units, or null when not known.
   */
  selectOwnItems(items: BabylonBaseItemImpl[], byGame = false,
                 unrendered?: { units: { id: number, type: BaseItemType }[], alive: () => ReadonlySet<number> | null }): void {
    this.ownSelectionCount++;
    const unrenderedUnits = (unrendered?.units ?? []).filter(unit => !items.some(item => item.getId() === unit.id));
    const total = items.length + unrenderedUnits.length;
    if (total && !byGame) {
      this.reportSelected();
    }
    if (total > 1) {
      // However it came about - the marquee, the touch box, or a tap that happened to catch two.
      // What this answers is whether a player ever holds more than one unit at once, which is the
      // thing the quest chain never asks him to do and quest 379 needs him to have learned.
      this.firstInteractionTrackerService.report('SELECT_GROUP', groupSizeDetail(total));
    }
    this.deselectCurrent();
    this.selectedOwnItems = [...items];
    this.selectedOwnItemIds.clear();
    this.selectedOwnItemTypes.clear();
    this.clearUnseen();
    items.forEach(item => {
      this.selectedOwnItemIds.add(item.getId());
      this.selectedOwnItemTypes.set(item.getId(), item.getBaseItemType());
    });
    unrenderedUnits.forEach(unit => {
      this.selectedOwnItemIds.add(unit.id);
      this.selectedOwnItemTypes.set(unit.id, unit.type);
      this.unseenOwnIds.add(unit.id);
    });
    if (this.unseenOwnIds.size) {
      this.unseenAlive = unrendered!.alive;
    }
    this.selectedOtherId = null;
    this.selectedOtherDiplomacy = null;
    this.selectedOtherItemTypeId = null;
    this.selectedOtherBaseId = null;
    this.selectedOwnItems.forEach(item => item.select(true));
    this.fireSelectionChanged();
    this.speakOwnSelection(items);
  }

  selectOther(id: number, diplomacy: Diplomacy, itemTypeId?: number, baseId?: number, item?: BabylonItem, itemTypeName?: string): void {
    this.reportSelected();
    this.deselectCurrent();
    this.selectedOwnItems = [];
    this.selectedOwnItemIds.clear();
    this.selectedOwnItemTypes.clear();
    this.clearUnseen();
    this.selectedOtherId = id;
    this.selectedOtherDiplomacy = diplomacy;
    this.selectedOtherItemTypeId = itemTypeId ?? null;
    this.selectedOtherBaseId = baseId ?? null;
    if (item) {
      item.select(true);
      this.selectedOtherItem = item;
    }
    this.fireSelectionChanged();
    this.speakOtherSelection(diplomacy, itemTypeName);
  }

  clearSelection(): void {
    this.deselectCurrent();
    this.selectedOwnItems = [];
    this.selectedOwnItemIds.clear();
    this.selectedOwnItemTypes.clear();
    this.clearUnseen();
    this.selectedOtherId = null;
    this.selectedOtherDiplomacy = null;
    this.selectedOtherItemTypeId = null;
    this.selectedOtherBaseId = null;
    this.fireSelectionChanged();
  }

  removeItem(id: number): void {
    const idx = this.selectedOwnItems.findIndex(item => item.getId() === id);
    if (idx >= 0) {
      this.selectedOwnItems.splice(idx, 1);
      // Keep id in selectedOwnItemIds so it can be reattached when scrolling back.
      // Do NOT fire selectionChanged — the selection hasn't changed from the user's
      // perspective, the item just scrolled out of view. Cockpit and cursor stay.
    }
  }

  /** Permanently remove a disposed item (sold/destroyed/contained). Updates selection. */
  disposeItem(id: number): void {
    const idx = this.selectedOwnItems.findIndex(item => item.getId() === id);
    if (idx >= 0) {
      this.selectedOwnItems.splice(idx, 1);
    }
    this.selectedOwnItemTypes.delete(id);
    this.unseenOwnIds.delete(id);
    if (this.selectedOwnItemIds.delete(id)) {
      this.fireSelectionChanged();
    }
  }

  /**
   * Called when a BabylonBaseItemImpl is created (item scrolls into view).
   * If its ID is in the persistent selection, reattach it.
   */
  tryReattachItem(item: BabylonBaseItemImpl): void {
    if (this.selectedOwnItemIds.has(item.getId())) {
      if (!this.selectedOwnItems.some(i => i.getId() === item.getId())) {
        this.selectedOwnItems.push(item);
        item.select(true);
        // A new instance for a unit that left the view and came back: whoever watches the rendered
        // instances (the cockpit's health and buildup) has to move to it - the old one is disposed
        // and gets no more updates. Not a selection change, so not fireSelectionChanged().
        this.reattachListeners.forEach(listener => listener(item));
      }
      // Seen for the first time: from now on the engine reports its death (disposeItem), and the
      // cockpit, built from the rendered units, has one more to show.
      if (this.unseenOwnIds.delete(item.getId())) {
        this.fireSelectionChanged();
      }
    }
  }

  removeOther(id: number): void {
    if (this.selectedOtherId === id) {
      if (this.selectedOtherItem) {
        this.selectedOtherItem.select(false);
        this.selectedOtherItem = null;
      }
      // Keep selectedOtherId and metadata — item just scrolled out of view.
      // Do NOT fire selectionChanged so cockpit stays visible.
    }
  }

  /** Permanently remove a disposed other item (destroyed). Clears selection. */
  disposeOther(id: number): void {
    if (this.selectedOtherId === id) {
      if (this.selectedOtherItem) {
        this.selectedOtherItem.select(false);
        this.selectedOtherItem = null;
      }
      this.selectedOtherId = null;
      this.selectedOtherDiplomacy = null;
      this.selectedOtherItemTypeId = null;
      this.selectedOtherBaseId = null;
      this.fireSelectionChanged();
    }
  }

  keepOnlyOfType(baseItemTypeId: number): void {
    const kept: BabylonBaseItemImpl[] = [];
    const removed: BabylonBaseItemImpl[] = [];
    for (const item of this.selectedOwnItems) {
      if (item.getBaseItemType().getId() === baseItemTypeId) {
        kept.push(item);
      } else {
        removed.push(item);
      }
    }
    const removedUnseen = [...this.unseenOwnIds].filter(id => this.selectedOwnItemTypes.get(id)?.getId() !== baseItemTypeId);
    if (removed.length === 0 && removedUnseen.length === 0) return;
    removed.forEach(item => {
      item.select(false);
      this.selectedOwnItemIds.delete(item.getId());
      this.selectedOwnItemTypes.delete(item.getId());
    });
    removedUnseen.forEach(id => {
      this.unseenOwnIds.delete(id);
      this.selectedOwnItemIds.delete(id);
      this.selectedOwnItemTypes.delete(id);
    });
    this.selectedOwnItems = kept;
    this.fireSelectionChanged();
  }

  hasOwnSelection(): boolean {
    this.pruneUnseen(false);
    return this.selectedOwnItemIds.size > 0;
  }

  getSelectedOwnItems(): BabylonBaseItemImpl[] {
    return this.selectedOwnItems;
  }

  getSelectedOwnItemIds(): number[] {
    this.pruneUnseen(true);
    return Array.from(this.selectedOwnItemIds);
  }

  /**
   * The selected own items of one type, by id - including those scrolled out of view.
   *
   * getSelectedOwnItems() only holds the rendered instances, so a unit that is selected and off
   * screen is missing from it although it is still selected and still takes orders.
   */
  getSelectedOwnItemIdsOfType(itemTypeId: number): number[] {
    this.pruneUnseen(true);
    const ids: number[] = [];
    for (const [id, type] of this.selectedOwnItemTypes) {
      if (type.getId() === itemTypeId) {
        ids.push(id);
      }
    }
    return ids;
  }

  getSelectedOtherId(): number | null {
    return this.selectedOtherId;
  }

  getBaseItemTypeForId(id: number): BaseItemType | undefined {
    return this.selectedOwnItemTypes.get(id);
  }

  getSelectedOtherDiplomacy(): Diplomacy | null {
    return this.selectedOtherDiplomacy;
  }

  getSelectedOtherItemTypeId(): number | null {
    return this.selectedOtherItemTypeId;
  }

  getSelectedOtherBaseId(): number | null {
    return this.selectedOtherBaseId;
  }

  getSelectedOtherAsBaseItem(): BabylonBaseItemImpl | null {
    return this.selectedOtherItem instanceof BabylonBaseItemImpl ? this.selectedOtherItem : null;
  }

  getMovableIds(): number[] {
    this.pruneUnseen(true);
    const ids: number[] = [];
    for (const [id, type] of this.selectedOwnItemTypes) {
      if (type.getPhysicalAreaConfig().fulfilledMovable()) {
        ids.push(id);
      }
    }
    return ids;
  }

  getAttackerIds(targetItemTypeId: number): number[] {
    this.pruneUnseen(true);
    const ids: number[] = [];
    for (const [id, type] of this.selectedOwnItemTypes) {
      const weapon = type.getWeaponType();
      if (weapon != null && !weapon.checkItemTypeDisallowed(targetItemTypeId)) {
        ids.push(id);
      }
    }
    return ids;
  }

  getHarvesterIds(): number[] {
    this.pruneUnseen(true);
    const ids: number[] = [];
    for (const [id, type] of this.selectedOwnItemTypes) {
      if (type.getHarvesterType() != null) {
        ids.push(id);
      }
    }
    return ids;
  }

  getBuilderIds(itemTypeId: number): number[] {
    this.pruneUnseen(true);
    const ids: number[] = [];
    for (const [id, type] of this.selectedOwnItemTypes) {
      const builder = type.getBuilderType();
      if (builder != null && builder.checkAbleToBuild(itemTypeId)) {
        ids.push(id);
      }
    }
    return ids;
  }

  getContainableIds(containerItemType: BaseItemType): number[] {
    const containerType = containerItemType.getItemContainerType();
    if (containerType == null) return [];
    this.pruneUnseen(true);
    const ids: number[] = [];
    for (const [id, type] of this.selectedOwnItemTypes) {
      if (containerType.isAbleToContain(type.getId())) {
        ids.push(id);
      }
    }
    return ids;
  }

  hasMovables(): boolean {
    this.pruneUnseen(false);
    for (const type of this.selectedOwnItemTypes.values()) {
      if (type.getPhysicalAreaConfig().fulfilledMovable()) return true;
    }
    return false;
  }

  hasAttackers(): boolean {
    this.pruneUnseen(false);
    for (const type of this.selectedOwnItemTypes.values()) {
      if (type.getWeaponType() != null) return true;
    }
    return false;
  }

  hasHarvesters(): boolean {
    this.pruneUnseen(false);
    for (const type of this.selectedOwnItemTypes.values()) {
      if (type.getHarvesterType() != null) return true;
    }
    return false;
  }

  /**
   * Check if the target item (a container) can contain any of the selected items.
   * Used for cursor display.
   */
  canContain(targetItem: BabylonBaseItemImpl): boolean {
    const baseItemType = targetItem.getBaseItemType();
    if (!baseItemType) return false;
    const containerType = baseItemType.getItemContainerType();
    if (containerType == null) return false;
    for (const [id, type] of this.selectedOwnItemTypes) {
      if (id !== targetItem.getId() && containerType.isAbleToContain(type.getId())) {
        return true;
      }
    }
    return false;
  }

  /**
   * Check if any selected builder can finalize-build the target item.
   * Used for cursor display.
   */
  canBeFinalizeBuild(targetItem: BabylonBaseItemImpl): boolean {
    if (targetItem.getBuildup() >= 1.0) return false;
    const targetItemTypeId = targetItem.getBaseItemType().getId();
    for (const [id, type] of this.selectedOwnItemTypes) {
      if (id === targetItem.getId()) continue;
      const builder = type.getBuilderType();
      if (builder != null && builder.checkAbleToBuild(targetItemTypeId)) {
        return true;
      }
    }
    return false;
  }

  addSelectionListener(callback: () => void): void {
    this.selectionListeners.push(callback);
  }

  /** A selected unit got a new rendered instance (it scrolled back into view). */
  addReattachListener(callback: (item: BabylonBaseItemImpl) => void): void {
    this.reattachListeners.push(callback);
  }

  removeSelectionListener(callback: () => void): void {
    const idx = this.selectionListeners.indexOf(callback);
    if (idx >= 0) {
      this.selectionListeners.splice(idx, 1);
    }
  }

  private deselectCurrent(): void {
    this.selectedOwnItems.forEach(item => item.select(false));
    if (this.selectedOtherItem) {
      this.selectedOtherItem.select(false);
      this.selectedOtherItem = null;
    }
  }

  private clearUnseen(): void {
    this.unseenOwnIds.clear();
    this.unseenAlive = null;
  }

  /**
   * Drops the never rendered units that died. Before an order always - one dead id fails the whole
   * order - and for the questions asked every frame at most every UNSEEN_CHECK_MILLIS.
   */
  private pruneUnseen(always: boolean): void {
    if (this.unseenOwnIds.size === 0 || !this.unseenAlive) {
      return;
    }
    const now = performance.now();
    if (!always && now - this.unseenCheckedAt < SelectionService.UNSEEN_CHECK_MILLIS) {
      return;
    }
    this.unseenCheckedAt = now;
    const alive = this.unseenAlive();
    if (!alive) {
      return;
    }
    let changed = false;
    for (const id of [...this.unseenOwnIds]) {
      if (!alive.has(id)) {
        this.unseenOwnIds.delete(id);
        this.selectedOwnItemIds.delete(id);
        this.selectedOwnItemTypes.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.fireSelectionChanged();
    }
  }

  private fireSelectionChanged(): void {
    this.selectionListeners.forEach(listener => listener());
  }

  private speakOwnSelection(items: BabylonBaseItemImpl[]): void {
    if (items.length === 0) return;

    const counts = new Map<string, number>();
    for (const item of items) {
      const name = item.getBaseItemType().getName();
      if (name) {
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
    if (counts.size === 0) return;

    const parts: string[] = [];
    for (const [name, count] of counts) {
      parts.push(count === 1 ? name : `${count} ${name}s`);
    }
    this.babylonAudioService.speakSelection(parts.join(', '));
  }

  private speakOtherSelection(diplomacy: Diplomacy, itemTypeName?: string): void {
    const name = itemTypeName ?? 'target';
    switch (diplomacy) {
      case Diplomacy.ENEMY:
        this.babylonAudioService.speakCommand(`Enemy ${name} spotted`);
        break;
      case Diplomacy.FRIEND:
        this.babylonAudioService.speakCommand(`Other player's ${name}`);
        break;
      case Diplomacy.RESOURCE:
        this.babylonAudioService.speakCommand(`Resource ${name}`);
        break;
      case Diplomacy.BOX:
        this.babylonAudioService.speakCommand(`Supply box`);
        break;
    }
  }
}
