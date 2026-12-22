import {inject, Injectable, NgZone} from '@angular/core';
import {
  BaseItemType,
  BaseItemUiService,
  Character,
  Diplomacy,
  GameUiControl,
  ItemCockpitBridge,
  ItemTypeService,
  PlayerBaseDto
} from '../../../gwtangular/GwtAngularFacade';
import {GwtAngularService} from '../../../gwtangular/GwtAngularService';
import {SelectionService} from '../../selection.service';
import {CockpitDisplayService} from '../cockpit-display.service';
import {BabylonAudioService} from '../../renderer/babylon-audio.service';
import {BabylonBaseItemImpl} from '../../renderer/babylon-base-item.impl';
import {CompactLayoutService} from '../compact-layout.service';
import {cancelOpenPlacer, onNextPlacement} from '../../renderer/placer-release';
import {ActionService} from '../../action.service';

// --- View-Model Interfaces ---

export interface OwnItemCockpitModel {
  imageUrl: string;
  itemTypeName: string;
  itemTypeDescr: string;
  buildupItems: BuildupItemModel[] | null;
  containerCount: number | null;
  /** How many units the selected container holds at most - shown as "3 / 10", null if no container. */
  containerMaxCount: number | null;
  containerId: number | null;
  canSell: boolean;
  buildupProgress: number | null;
  health: number;
  factoryId: number | null;
  factoryQueue: FactoryQueueEntryModel[] | null;
  factoryQueueFull: boolean;
}

export interface FactoryQueueEntryModel {
  imageUrl: string;
  itemTypeId: number;
  /** 0..1 for the actively built (first) entry, null for waiting entries. */
  progress: number | null;
  /** Index into the waiting queue for cancellation; null for the active entry (not cancelable). */
  queueIndex: number | null;
}

/** Max units in flight per factory (active + waiting). Mirrors SyncFactory.MAX_BUILD_QUEUE. */
const MAX_BUILD_QUEUE = 10;

export interface BuildupItemModel {
  imageUrl: string;
  itemTypeId: number;
  itemTypeName: string;
  price: number;
  itemCount: number;
  itemLimit: number;
  enabled: boolean;
  buildLimitReached: boolean;
  buildHouseSpaceReached: boolean;
  buildNoMoney: boolean;
}

export interface OwnMultipleModel {
  ownItemCockpit: OwnItemCockpitModel;
  count: number;
  baseItemTypeId: number;
}

export interface OtherItemCockpitModel {
  id: number;
  imageUrl: string;
  itemTypeName: string;
  itemTypeDescr: string;
  baseId?: number;
  baseName: string;
  friend: boolean;
  bot: boolean;
  resource: boolean;
  resourceAmount: number | null;
  box: boolean;
  health: number | null;
}

function getImageServiceUrl(thumbnailId: number | null): string {
  return thumbnailId != null ? `/rest/image/${thumbnailId}` : '';
}

@Injectable({providedIn: 'root'})
export class ItemCockpitService {
  ownItemCockpit: OwnItemCockpitModel | null = null;
  ownMultipleItems: OwnMultipleModel[] | null = null;
  otherItemCockpit: OtherItemCockpitModel | null = null;
  count: number = 0;
  private initialized = false;
  /**
   * The builders whose build button opened the placer. When none of them is selected any more the
   * placer closes: in the phone test the player selected something else to get rid of it, and the
   * builder went while the placer stayed (2026-10-05).
   */
  private buildPlacerBuilderIds: number[] | null = null;
  private watchedBuildupItem: BabylonBaseItemImpl | null = null;
  private watchedHealthItems: BabylonBaseItemImpl[] = [];

  /** What the phone's item panel says it is about: the selected type, how many, or several kinds. */
  get panelTitle(): string {
    if (this.ownItemCockpit) {
      return this.count > 1 ? `${this.count}× ${this.ownItemCockpit.itemTypeName}` : this.ownItemCockpit.itemTypeName;
    }
    if (this.ownMultipleItems) {
      return `${this.count} units`;
    }
    return this.otherItemCockpit?.itemTypeName ?? 'Selection';
  }

  private readonly actionService = inject(ActionService);

  constructor(
    private selectionService: SelectionService,
    private gwtAngularService: GwtAngularService,
    private cockpitDisplayService: CockpitDisplayService,
    private babylonAudioService: BabylonAudioService,
    private compactLayout: CompactLayoutService,
    private zone: NgZone
  ) {
    selectionService.addSelectionListener(() => this.onSelectionChanged());
    selectionService.addReattachListener(item => this.onItemReattached(item));
  }

  /**
   * A selected unit scrolled out of view and back: it has a new rendered instance, and the health and
   * buildup callbacks still sat on the disposed one. The Badger of Sierra-30 (playtest 13.12.) burned
   * under attack while its cockpit showed 100 % - the value from when it was selected.
   */
  private onItemReattached(item: BabylonBaseItemImpl): void {
    const model = this.ownItemCockpit;
    if (!model) {
      return;
    }
    this.watchedHealthItems = this.watchedHealthItems.filter(watched => watched.getId() !== item.getId());
    this.zone.run(() => {
      model.health = item.getHealth();
      if (this.selectionService.getSelectedOwnItems().length === 1) {
        const buildup = item.getBuildup();
        model.buildupProgress = buildup < 1.0 ? buildup : null;
      }
    });
    this.watchHealth([item], model);
    if (this.watchedBuildupItem && this.watchedBuildupItem.getId() === item.getId()) {
      this.unwatchBuildup();
      this.watchBuildup([item]);
    }
  }

  private get itemTypeService(): ItemTypeService {
    return this.gwtAngularService.gwtAngularFacade.itemTypeService;
  }

  private get baseItemUiService(): BaseItemUiService {
    return this.gwtAngularService.gwtAngularFacade.baseItemUiService;
  }

  private get gameUiControl(): GameUiControl {
    return this.gwtAngularService.gwtAngularFacade.gameUiControl;
  }

  private get itemCockpitBridge(): ItemCockpitBridge {
    return this.gwtAngularService.gwtAngularFacade.itemCockpitBridge;
  }

  init(): void {
    this.initialized = true;
    this.itemCockpitBridge.setCockpitStateCallback(() => this.onStateChanged());
  }

  private onSelectionChanged(): void {
    this.closeBuildPlacerWithoutBuilder();
    // Lazy init: bridge becomes available after WASM loads
    if (!this.gwtAngularService.gwtAngularFacade.itemCockpitBridge) return;
    if (!this.initialized) {
      this.init();
    }
    // Unwatch from previous selection
    this.itemCockpitBridge.unwatchContainerCount();
    this.itemCockpitBridge.unwatchFactoryQueue();
    this.unwatchBuildup();
    this.unwatchHealth();

    const selectedItems = this.selectionService.getSelectedOwnItems();
    if (selectedItems.length > 0) {
      // Own selection
      const groupedByType = new Map<number, typeof selectedItems>();
      for (const item of selectedItems) {
        const typeId = item.getBaseItemType().getId();
        let group = groupedByType.get(typeId);
        if (!group) {
          group = [];
          groupedByType.set(typeId, group);
        }
        group.push(item);
      }

      if (groupedByType.size === 1) {
        // Single type selected
        const [typeId, items] = groupedByType.entries().next().value!;
        const baseItemType = this.itemTypeService.getBaseItemTypeAngular(typeId);
        this.ownItemCockpit = this.createOwnItemCockpit(baseItemType, items);
        this.ownMultipleItems = null;
        this.otherItemCockpit = null;
        // Units selected off screen ("All") are in the selection but have no rendered instance yet.
        this.count = Math.max(items.length, this.selectionService.getSelectedOwnItemIdsOfType(typeId).length);
        this.watchBuildup(items);
        this.watchHealth(items, this.ownItemCockpit);
      } else {
        // Multiple types selected
        this.ownItemCockpit = null;
        this.ownMultipleItems = this.createOwnMultipleInfo(groupedByType);
        this.otherItemCockpit = null;
        this.count = Math.max(selectedItems.length, this.selectionService.getSelectedOwnItemIds().length);
      }
      this.cockpitDisplayService.showItemCockpit = true;
      // On a phone the panel is a collapsed overlay, and selecting something the panel has buttons
      // for is the player asking for them: the build menu of a builder or factory, the unload button
      // of a transporter, and for several kinds at once the "keep only this kind" buttons - a box
      // around a crowded base catches buildings and harvesters with the vipers, and those buttons
      // are how the vipers are picked out of it. Everything else - a harvester, a viper - is
      // commanded on the field, and an open overlay covers the field; so the panel closes then.
      // It used to be left as it was, which made the same tap show the panel after a builder and
      // not after nothing (reported from a phone, 2026-09-18). This fires on selection changes
      // only, so a panel the player tapped shut stays shut.
      const own = this.ownItemCockpit;
      const hasButtons = !!this.ownMultipleItems
        || (!!own && ((!!own.buildupItems && own.buildupProgress == null) || own.containerCount != null));
      if (hasButtons) {
        this.compactLayout.open('item');
      } else {
        this.compactLayout.closeIfOpen('item');
      }
    } else if (this.selectionService.getSelectedOtherId() != null) {
      // Other selection
      this.ownItemCockpit = null;
      this.ownMultipleItems = null;
      this.otherItemCockpit = this.createOtherItemCockpit();
      this.count = 1;
      this.cockpitDisplayService.showItemCockpit = true;
      this.watchOtherHealth(this.otherItemCockpit);
    } else {
      // No selection
      this.ownItemCockpit = null;
      this.ownMultipleItems = null;
      this.otherItemCockpit = null;
      this.count = 0;
      this.cockpitDisplayService.showItemCockpit = false;
      // Nothing selected, nothing to show: an overlay left standing open would keep the icon lit
      // and steal the bottom of the screen for an empty panel - and it is in the way exactly when
      // it matters, since clicking a buildup button drops the selection and starts the placer.
      this.compactLayout.closeIfOpen('item');
    }
  }

  private createOwnItemCockpit(baseItemType: BaseItemType, items: { getId(): number }[]): OwnItemCockpitModel {
    const canSell = !this.gameUiControl.isSellSuppressed();

    const firstItem = items[0] as BabylonBaseItemImpl;
    const currentBuildup = firstItem.getBuildup();

    const model: OwnItemCockpitModel = {
      imageUrl: getImageServiceUrl(baseItemType.getThumbnail()),
      itemTypeName: baseItemType.getName(),
      itemTypeDescr: baseItemType.getDescription(),
      buildupItems: this.createBuildupItems(baseItemType),
      containerCount: null,
      containerMaxCount: null,
      containerId: null,
      canSell,
      buildupProgress: currentBuildup < 1.0 ? currentBuildup : null,
      health: firstItem.getHealth(),
      factoryId: null,
      factoryQueue: null,
      factoryQueueFull: false
    };

    // Container info
    if (baseItemType.getItemContainerType() != null && items.length === 1) {
      const containerId = items[0].getId();
      model.containerId = containerId;
      model.containerCount = 0; // Initial; will be updated by watch
      model.containerMaxCount = baseItemType.getItemContainerType()!.getMaxCount();
      this.itemCockpitBridge.watchContainerCount(containerId, (count: number) => {
        this.zone.run(() => {
          model.containerCount = count;
        });
      });
    }

    // Factory build queue (single selected factory only)
    if (baseItemType.getFactoryType() != null && items.length === 1) {
      const factoryId = items[0].getId();
      model.factoryId = factoryId;
      this.itemCockpitBridge.watchFactoryQueue(factoryId, (snapshot: number[]) => {
        this.zone.run(() => {
          this.applyFactoryQueueSnapshot(model, snapshot);
        });
      });
    }

    return model;
  }

  /**
   * snapshot = [activeTypeId (0 = idle), progressPermille (0..1000), ...waitingTypeIds].
   * Builds the queue strip: entry 0 is the actively built unit (with progress), the rest are waiting.
   */
  private applyFactoryQueueSnapshot(model: OwnItemCockpitModel, snapshot: number[]): void {
    const activeTypeId = snapshot.length > 0 ? snapshot[0] : 0;
    const progressPermille = snapshot.length > 1 ? snapshot[1] : 0;
    const waitingIds = snapshot.slice(2);

    const entries: FactoryQueueEntryModel[] = [];
    if (activeTypeId > 0) {
      entries.push({
        imageUrl: this.thumbnailUrlForType(activeTypeId),
        itemTypeId: activeTypeId,
        progress: progressPermille / 1000,
        queueIndex: null
      });
    }
    waitingIds.forEach((typeId, index) => {
      entries.push({
        imageUrl: this.thumbnailUrlForType(typeId),
        itemTypeId: typeId,
        progress: null,
        queueIndex: index
      });
    });

    model.factoryQueue = entries.length > 0 ? entries : null;
    const pending = (activeTypeId > 0 ? 1 : 0) + waitingIds.length;
    model.factoryQueueFull = pending >= MAX_BUILD_QUEUE;
  }

  private thumbnailUrlForType(itemTypeId: number): string {
    return getImageServiceUrl(this.itemTypeService.getBaseItemTypeAngular(itemTypeId).getThumbnail());
  }

  private createBuildupItems(baseItemType: BaseItemType): BuildupItemModel[] | null {
    let ableToBuildIds: number[] | null = null;

    if (baseItemType.getBuilderType() != null) {
      ableToBuildIds = baseItemType.getBuilderType()!.getAbleToBuildIds();
    } else if (baseItemType.getFactoryType() != null) {
      ableToBuildIds = baseItemType.getFactoryType()!.getAbleToBuildIds();
    }

    if (!ableToBuildIds || ableToBuildIds.length === 0) {
      return null;
    }

    const planetConfig = this.gameUiControl.getPlanetConfig();
    const models: BuildupItemModel[] = [];

    for (const itemTypeId of ableToBuildIds) {
      if (planetConfig.imitation4ItemType(itemTypeId) <= 0) {
        continue;
      }

      const toBuild = this.itemTypeService.getBaseItemTypeAngular(itemTypeId);
      const model = this.createBuildupItemModel(toBuild);
      models.push(model);
    }

    return models.length > 0 ? models : null;
  }

  private createBuildupItemModel(toBuild: BaseItemType): BuildupItemModel {
    const itemTypeId = toBuild.getId();
    const itemCount = this.baseItemUiService.getMyItemCount(itemTypeId);
    const itemLimit = this.gameUiControl.getMyLimitation4ItemType(itemTypeId);
    const price = toBuild.getPrice();
    const resources = this.baseItemUiService.getResources();
    const usedHouseSpace = this.baseItemUiService.getUsedHouseSpace();
    const houseSpace = this.baseItemUiService.getHouseSpace();
    const planetHouseSpace = this.gameUiControl.getPlanetConfig().getHouseSpace();
    const totalHouseSpace = houseSpace + planetHouseSpace;

    let enabled = true;
    let buildLimitReached = false;
    let buildHouseSpaceReached = false;
    let buildNoMoney = false;

    if (itemCount + 1 > itemLimit) {
      buildLimitReached = true;
      enabled = false;
    } else if (usedHouseSpace + toBuild.getConsumingHouseSpace() > totalHouseSpace) {
      buildHouseSpaceReached = true;
      enabled = false;
    } else if (price > resources) {
      buildNoMoney = true;
      enabled = false;
    }

    return {
      imageUrl: getImageServiceUrl(toBuild.getThumbnail()),
      itemTypeId,
      itemTypeName: toBuild.getName(),
      price,
      itemCount,
      itemLimit,
      enabled,
      buildLimitReached,
      buildHouseSpaceReached,
      buildNoMoney
    };
  }

  private createOwnMultipleInfo(groupedByType: Map<number, {
    getId(): number,
    getBaseItemType(): BaseItemType
  }[]>): OwnMultipleModel[] {
    const models: OwnMultipleModel[] = [];
    for (const [typeId, items] of groupedByType) {
      const baseItemType = this.itemTypeService.getBaseItemTypeAngular(typeId);
      const canSell = !this.gameUiControl.isSellSuppressed();
      models.push({
        ownItemCockpit: {
          imageUrl: getImageServiceUrl(baseItemType.getThumbnail()),
          itemTypeName: baseItemType.getName(),
          itemTypeDescr: baseItemType.getDescription(),
          buildupItems: null,
          containerCount: null,
          containerMaxCount: null,
          containerId: null,
          canSell,
          buildupProgress: null,
          health: 1.0,
          factoryId: null,
          factoryQueue: null,
          factoryQueueFull: false
        },
        count: items.length,
        baseItemTypeId: typeId
      });
    }
    return models;
  }

  private createOtherItemCockpit(): OtherItemCockpitModel {
    const id = this.selectionService.getSelectedOtherId()!;
    const diplomacy = this.selectionService.getSelectedOtherDiplomacy()!;
    const itemTypeId = this.selectionService.getSelectedOtherItemTypeId();
    const baseId = this.selectionService.getSelectedOtherBaseId();

    let imageUrl = '';
    let itemTypeName = '';
    let itemTypeDescr = '';
    let baseName = '';
    let friend = false;
    let bot = false;
    let resource = false;
    let resourceAmount: number | null = null;
    let box = false;

    if (itemTypeId != null) {
      if (diplomacy === Diplomacy.RESOURCE) {
        const resourceType = this.itemTypeService.getResourceItemTypeAngular(itemTypeId);
        imageUrl = getImageServiceUrl(resourceType.getThumbnail());
        itemTypeName = resourceType.getName();
        itemTypeDescr = resourceType.getDescription();
        resource = true;
        resourceAmount = resourceType.getAmount();
      } else if (diplomacy === Diplomacy.BOX) {
        // Box items don't have a specific TS type service method yet
        imageUrl = '';
        itemTypeName = 'Box';
        itemTypeDescr = '';
        box = true;
      } else {
        // Base item (FRIEND, ENEMY)
        const baseItemType = this.itemTypeService.getBaseItemTypeAngular(itemTypeId);
        imageUrl = getImageServiceUrl(baseItemType.getThumbnail());
        itemTypeName = baseItemType.getName();
        itemTypeDescr = baseItemType.getDescription();

        if (baseId != null) {
          const bases = this.baseItemUiService.getBases();
          const playerBase = bases.find((b: PlayerBaseDto) => b.getBaseId() === baseId);
          if (playerBase) {
            const character = playerBase.getCharacter();
            if (character === Character.HUMAN) {
              const name = playerBase.getName();
              if (!name || name.trim() === '') {
                baseName = 'Unnamed user';
              } else {
                baseName = name;
              }
              friend = diplomacy === Diplomacy.FRIEND;
            } else if (character === Character.BOT) {
              baseName = playerBase.getName();
              bot = true;
            } else if (character === Character.BOT_NCP) {
              baseName = playerBase.getName();
              friend = true;
              bot = true;
            }
          }
        }
      }
    }

    const otherBaseItem = this.selectionService.getSelectedOtherAsBaseItem();
    return {
      id,
      imageUrl,
      itemTypeName,
      itemTypeDescr,
      baseId: baseId ?? undefined,
      baseName,
      friend,
      bot,
      resource,
      resourceAmount,
      box,
      health: otherBaseItem ? otherBaseItem.getHealth() : null
    };
  }

  /** Called from Java when item count, house space, or resources change */
  private onStateChanged(): void {
    if (this.ownItemCockpit?.buildupItems) {
      this.refreshBuildupState(this.ownItemCockpit.buildupItems);
    }
    if (this.ownMultipleItems) {
      for (const multi of this.ownMultipleItems) {
        if (multi.ownItemCockpit.buildupItems) {
          this.refreshBuildupState(multi.ownItemCockpit.buildupItems);
        }
      }
    }
  }

  private refreshBuildupState(buildupItems: BuildupItemModel[]): void {
    const resources = this.baseItemUiService.getResources();
    const usedHouseSpace = this.baseItemUiService.getUsedHouseSpace();
    const houseSpace = this.baseItemUiService.getHouseSpace();
    const planetHouseSpace = this.gameUiControl.getPlanetConfig().getHouseSpace();
    const totalHouseSpace = houseSpace + planetHouseSpace;

    for (const item of buildupItems) {
      const toBuild = this.itemTypeService.getBaseItemTypeAngular(item.itemTypeId);
      item.itemCount = this.baseItemUiService.getMyItemCount(item.itemTypeId);
      item.itemLimit = this.gameUiControl.getMyLimitation4ItemType(item.itemTypeId);

      item.buildLimitReached = false;
      item.buildHouseSpaceReached = false;
      item.buildNoMoney = false;
      item.enabled = true;

      if (item.itemCount + 1 > item.itemLimit) {
        item.buildLimitReached = true;
        item.enabled = false;
      } else if (usedHouseSpace + toBuild.getConsumingHouseSpace() > totalHouseSpace) {
        item.buildHouseSpaceReached = true;
        item.enabled = false;
      } else if (item.price > resources) {
        item.buildNoMoney = true;
        item.enabled = false;
      }
    }
  }

  private watchBuildup(items: BabylonBaseItemImpl[]): void {
    if (items.length !== 1) return;
    const item = items[0];
    if (item.getBuildup() >= 1.0) return;

    this.watchedBuildupItem = item;
    item.setBuildupCallback((buildup: number) => {
      this.zone.run(() => {
        if (this.ownItemCockpit) {
          this.ownItemCockpit.buildupProgress = buildup < 1.0 ? buildup : null;
        }
      });
    });
  }

  private unwatchBuildup(): void {
    if (this.watchedBuildupItem) {
      this.watchedBuildupItem.setBuildupCallback(null);
      this.watchedBuildupItem = null;
    }
  }

  private watchHealth(items: BabylonBaseItemImpl[], model: OwnItemCockpitModel): void {
    for (const item of items) {
      this.watchedHealthItems.push(item);
      item.setHealthCallback((health: number) => {
        this.zone.run(() => {
          model.health = health;
        });
      });
    }
  }

  private watchOtherHealth(model: OtherItemCockpitModel): void {
    const otherBaseItem = this.selectionService.getSelectedOtherAsBaseItem();
    if (!otherBaseItem) return;
    this.watchedHealthItems.push(otherBaseItem);
    otherBaseItem.setHealthCallback((health: number) => {
      this.zone.run(() => {
        model.health = health;
      });
    });
  }

  private unwatchHealth(): void {
    for (const item of this.watchedHealthItems) {
      item.setHealthCallback(null);
    }
    this.watchedHealthItems = [];
  }

  // --- Command methods called from the component ---

  onBuild(itemTypeId: number): void {
    const selectedIds = this.selectionService.getSelectedOwnItemIds();
    if (selectedIds.length === 0) {
      return;
    }

    const firstId = selectedIds[0];
    const baseItemType = this.selectionService.getBaseItemTypeForId(firstId);
    if (!baseItemType) {
      return;
    }

    if (baseItemType.getBuilderType() != null) {
      // Placed, the builder stays selected - the camera goes along with it and the brackets say whom
      // it follows (2026-10-14). Until 2026-10-14 it was put down here: while the player waits for it
      // a tap on the ground would be a move order that throws the build away (phone test, quest 386,
      // 2026-10-02). The action service now takes that tap as putting it down instead.
      onNextPlacement(() => this.actionService.guardBuildOrder(selectedIds));
      this.buildPlacerBuilderIds = selectedIds;
      this.itemCockpitBridge.requestBuild(firstId, itemTypeId);
    } else if (baseItemType.getFactoryType() != null) {
      const toBuildType = this.itemTypeService.getBaseItemTypeAngular(itemTypeId);
      this.babylonAudioService.speakCommand(`Producing ${toBuildType.getName()}`);
      this.itemCockpitBridge.requestFabricate(selectedIds, itemTypeId);
    }
  }

  /** No-op once the placer has built or closed: the open-placer hook is cleared then. */
  private closeBuildPlacerWithoutBuilder(): void {
    if (!this.buildPlacerBuilderIds) {
      return;
    }
    const selected = this.selectionService.getSelectedOwnItemIds();
    if (this.buildPlacerBuilderIds.some(id => selected.includes(id))) {
      return;
    }
    this.buildPlacerBuilderIds = null;
    // What took the builder's place: own units, a resource, an enemy... or nothing at all.
    const other = this.selectionService.getSelectedOtherDiplomacy();
    const now = selected.length > 0 ? 'own' : other ? other.toLowerCase() : 'none';
    cancelOpenPlacer('deselect sel=' + now);
  }

  onCancelQueue(queueIndex: number): void {
    if (this.ownItemCockpit?.factoryId != null) {
      this.itemCockpitBridge.requestCancelFactoryQueue(this.ownItemCockpit.factoryId, queueIndex);
    }
  }

  onSell(): void {
    const itemIds = this.selectionService.getSelectedOwnItemIds();
    if (itemIds.length > 0) {
      this.itemCockpitBridge.sellItems(itemIds);
    }
  }

  onUnload(containerId: number): void {
    this.buildPlacerBuilderIds = null; // the next placer is the unload's, which no builder owns
    this.itemCockpitBridge.requestUnload(containerId);
  }

  keepOnlyOfType(baseItemTypeId: number): void {
    this.selectionService.keepOnlyOfType(baseItemTypeId);
  }
}
