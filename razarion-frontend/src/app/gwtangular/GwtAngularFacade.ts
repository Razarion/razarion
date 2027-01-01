// ---------- Root ----------

import {ConditionTrigger} from "../generated/razarion-share";

export abstract class GwtAngularFacade {
  gwtAngularBoot!: GwtAngularBoot;
  gameUiControl!: GameUiControl;
  screenCover!: ScreenCover;
  mainCockpit!: MainCockpit;
  questCockpit!: QuestCockpit;
  chatCockpit!: ChatCockpit;
  inGameQuestVisualizationService!: InGameQuestVisualizationService;
  baseItemPlacerPresenter!: BaseItemPlacerPresenter;
  statusProvider!: StatusProvider;
  babylonRenderServiceAccess!: BabylonRenderServiceAccess;
  inputService!: InputService;
  terrainTypeService!: TerrainTypeService;
  itemTypeService!: ItemTypeService;
  baseItemUiService!: BaseItemUiService
  modelDialogPresenter!: ModelDialogPresenter;
  serverRestartPresenter!: ServerRestartPresenter;
  planetChangePresenter!: PlanetChangePresenter;
  inventoryTypeService!: InventoryTypeService;
  inventoryUiService!: InventoryUiService;
  terrainUiService!: TerrainUiService;
  resourceUiService!: ResourceUiService;
  boxUiService!: BoxUiService;
  gameCommandService!: GameCommandService;
  itemCockpitBridge!: ItemCockpitBridge;

  abstract onCrash(): void;
}

// ---------- Boot ----------

export interface GwtAngularBoot {
  loadThreeJsModels(): Promise<void>;
}

// ---------- Common ----------

export interface GameUiControl {
  getPlanetConfig(): PlanetConfig;

  getColdGameUiContext(): ColdGameUiContext;

  getMyLimitation4ItemType(itemTypeId: number): number;

  isSellSuppressed(): boolean;
}

export interface ColdGameUiContext {
  getAudioConfig(): AudioConfig | null;

  getInGameQuestVisualConfig(): InGameQuestVisualConfig;
}

export interface AudioConfig {


  getOnQuestActivated(): number | null;
}

export interface InGameQuestVisualConfig {
  getNodesMaterialId(): number | null;

  getPlaceNodesMaterialId(): number | null;

  getRadius(): number;

  getOutOfViewNodesMaterialId(): number | null;

  getOutOfViewSize(): number;

  getOutOfViewDistanceFromCamera(): number;
}


export interface Index {
  getX(): number;

  getY(): number;

  add(deltaX: number, deltaY: number): Index;

  toString(): string;
}

export interface DecimalPosition {
  getX(): number;

  getY(): number;

  add(x: number, y: any): DecimalPosition;

  divide(x: number, y: number): DecimalPosition;

  toString(): string;
}

export interface Vertex {
  getX(): number;

  getY(): number;

  getZ(): number;

  distance(vertex: Vertex): number;

  toString(): string;
}

export interface JsonDecimalPosition {
  x: number;
  y: number;
}

export interface NativeVertexDto {
  x: number;
  y: number;
  z: number;
}

export interface StatusProvider {
  getClientAlarms(): Alarm[];

  requestServerAlarms(): Promise<Alarm[]>;
}

export interface Rectangle {

}

export interface I18nString {
  getString(): string;
}

export interface Alarm {
  angularTypeString(): string;

  angularDateAsLong(): number;

  getText(): string;

  getId(): number;
}

export interface ScreenCover {
  showStoryCover(html: string): void;

  hideStoryCover(): void;

  removeLoadingCover(): void;

  onStartupProgress(percent: number): void
}

export interface InputService {
  onViewFieldChanged(
    bottomLeftX: number, bottomLeftY: number,
    bottomRightX: number, bottomRightY: number,
    topRightX: number, topRightY: number,
    topLeftX: number, topLeftY: number): void;
}

export interface GameCommandService {
  moveCmd(itemIds: number[], x: number, y: number): void;

  attackCmd(itemIds: number[], targetId: number): void;

  harvestCmd(itemIds: number[], resourceId: number): void;

  pickBoxCmd(itemIds: number[], boxId: number): void;

  loadContainerCmd(itemIds: number[], containerId: number): void;

  finalizeBuildCmd(itemIds: number[], toBeFinalizedId: number): void;

  setMoveCommandAckCallback(callback: () => void): void;
}

export interface ItemCockpitBridge {
  requestBuild(builderId: number, itemTypeId: number): void;

  requestFabricate(factoryIds: number[], itemTypeId: number): void;

  requestCancelFactoryQueue(factoryId: number, queueIndex: number): void;

  sellItems(itemIds: number[]): void;

  surrenderBase(): void;

  requestUnload(containerId: number): void;

  setCockpitStateCallback(callback: () => void): void;

  watchContainerCount(containerId: number, callback: (count: number) => void): void;

  unwatchContainerCount(): void;

  // snapshot = [activeTypeId (0 = idle), progressPermille (0..1000), ...waitingTypeIds]
  watchFactoryQueue(factoryId: number, callback: (snapshot: number[]) => void): void;

  unwatchFactoryQueue(): void;
}

export interface ItemTypeService {
  getResourceItemTypeAngular(resourceItemTypeId: number): ResourceItemType;

  getBaseItemTypeAngular(baseItemTypeId: number): BaseItemType;

  getAllBaseItemTypes(): BaseItemType[];
}

export interface TerrainTypeService {
  getTerrainObjectConfig(id: number): TerrainObjectConfig;

  getGroundConfig(groundConfigId: number): GroundConfig;
}

// ---------- SyncBaseItems ----------

export interface BaseItemUiService {
  getVisibleNativeSyncBaseItemTickInfos(bottomLeft: DecimalPosition, topRight: DecimalPosition): NativeSyncBaseItemTickInfo[];

  diplomacy4SyncBaseItem(nativeSyncBaseItemTickInfo: NativeSyncBaseItemTickInfo): Diplomacy;

  getBases(): PlayerBaseDto[];

  /**
   * Returns the position of the nearest enemy to the given position.
   * This searches ALL enemies, not just visible ones.
   * @param enemyItemTypeId filter by item type (only used if enemyItemTypeIdUsed is true)
   * @param enemyItemTypeIdUsed if true, filter by enemyItemTypeId; if false, any enemy
   */
  getNearestEnemyPosition(fromX: number, fromY: number, enemyItemTypeId: number, enemyItemTypeIdUsed: boolean): Vertex | null;

  getMyItemCount(itemTypeId: number): number;

  /**
   * Number of items the given base owns - buildings included, and counted over the whole planet,
   * not only over the view field.
   */
  getBaseItemCount(baseId: number): number;

  /**
   * Returns id+itemTypeId+position for ALL of the player's own units (not just visible ones).
   * Used by the cockpit selection-cycle shortcuts to navigate the camera to off-screen units.
   */
  getMyOwnSyncItemTickInfos(): NativeSyncBaseItemTickInfo[];

  /**
   * The player's own selectable items and the enemies a quest is about, over the whole planet -
   * what the quest tips decide from, whether an item is on screen or not.
   * @param enemyItemTypeId enemies of this type; 0 for every enemy, a negative value for none
   */
  getTipItemStates(enemyItemTypeId: number): TipItemState[];

  /**
   * The nearest building (not a unit) of another base, anywhere on the planet, or null. Only getX and
   * getY are there. The sail tip keeps a landing away from other players' bases with it (quest 486).
   */
  getNearestForeignBuildingPosition(x: number, y: number): DecimalPosition | null;

  getResources(): number;

  getUsedHouseSpace(): number;

  getHouseSpace(): number;
}

export interface TipItemState {
  id: number;
  itemTypeId: number;
  own: boolean;
  x: number;
  y: number;
  idle: boolean;
  /** 1 when finished; construction sites are below. */
  buildup: number;
  /** Item types a factory has queued, the one in production first; empty for anything else. */
  factoryBuildQueue: number[];
  /** What a factory has in production or a builder is building, 0 for nothing - not in factoryBuildQueue. */
  constructingTypeId: number;
  /** How far that is, 0..1; 0 while a factory warms up. */
  constructing: number;
  /** Item types a container carries; empty for anything else. Carried units are not in the list. */
  cargo: number[];
  /** A harvester at work on a crystal, not while it drives there; harvestX/Y is the crystal. */
  harvesting?: boolean;
  harvestX?: number;
  harvestY?: number;
  /** The bot an enemy item belongs to, 0 for a player base and for own items. */
  botId?: number;
}

export interface NativeSyncBaseItemTickInfo {
  id: number;
  itemTypeId: number;
  x: number;
  y: number;
  baseId: number;
  /** 0..1. Optional: the client builds before 2026-12-13 did not pass it, and mocks may leave it out. */
  health?: number;
}

export interface PlayerBaseDto {
  getBaseId(): number;

  getName(): string;

  getCharacter(): Character;

  /**
   * When the base was built, as epoch millis, stamped by the server when it was created and kept
   * across planet restores. 0 for bases that already existed before this was tracked.
   */
  getCreatedMillis(): number;
}

export enum Character {
  HUMAN = "HUMAN",
  BOT = "BOT",
  BOT_NCP = "BOT_NCP"
}

// ---------- Configs ----------

export interface PlanetConfig {
  getId(): number;

  getSize(): DecimalPosition;

  getHouseSpace(): number;

  /** Razarion a base can hold at most. 0 means unlimited, as PlayerBase.addResource reads it. */
  getMaxRazarion(): number;

  getInternalName(): string;

  /** The players of this planet are enemies of each other, see docs/game-design/planet-split.md. */
  isPvp(): boolean;

  imitation4ItemType(itemTypeId: number): number;
}

export interface TerrainObjectConfig {
  getModel3DId(): number;

  getId(): number;

  getInternalName(): string;

  getRadius(): number;

  setRadius(radius: number): void;

  toString(): string;
}

export interface GroundConfig {
  getId(): number;

  getInternalName(): string;

  getGroundBabylonMaterialId(): number;

  getUnderWaterBabylonMaterialId(): number;

  getAsphaltBabylonMaterialId(): number;

  getWaterBabylonMaterialId(): number;
}

// ---------- ItemType ----------

export interface ItemType {
  getId(): number;

  getInternalName(): string;

  getName(): string;

  getDescription(): string;

  getModel3DId(): number | null;

  getThumbnail(): number | null;
}

export interface BaseItemType extends ItemType {
  getPhysicalAreaConfig(): PhysicalAreaConfig;

  getBuilderType(): BuilderType | null;

  getWeaponType(): WeaponType | null;

  getHarvesterType(): HarvesterType | null;

  getItemContainerType(): ItemContainerType | null;

  getFactoryType(): FactoryType | null;

  getExplosionParticleId(): number | null;

  getExplosionAudioItemConfigId(): number | null;

  getSpawnAudioId(): number | null;

  getBuildArmAudioId(): number | null;

  getDriveAudioId(): number | null;
  getHarvestAudioId(): number | null;
  getBuildAudioId(): number | null;

  getGroundDecalRadius(): number;

  getPrice(): number;

  getConsumingHouseSpace(): number;
}

export interface ResourceItemType extends ItemType {
  getRadius(): number;

  isFixVerticalNorm(): boolean;

  getAmount(): number;
}

export interface BoxItemType extends ItemType {
  getRadius(): number;

  isFixVerticalNorm(): boolean;
}

export interface PhysicalAreaConfig {
  getRadius(): number;

  getTerrainType(): TerrainType;

  fulfilledMovable(): boolean;

  isFixVerticalNorm(): boolean;
}

export interface BuilderType {
  checkAbleToBuild(itemTypeId: number): boolean;

  getAbleToBuildIds(): number[];

  getBuildAnimationWarmupSeconds(): number;

  getBuildAnimationCooldownSeconds(): number;
}

export interface ItemContainerType {
  isAbleToContain(itemTypeId: number): boolean;

  /** How far from the container a unit can be unloaded (SyncItemContainer.allowedUnload). */
  getRange(): number;

  /** How many units fit in at once (SyncItemContainer.load turns away the rest). */
  getMaxCount(): number;
}

export interface FactoryType {
  getAbleToBuildIds(): number[];
  getAnimationIntroSeconds(): number;
  getAnimationOutroSeconds(): number;
  getRallyOffsetX(): number;
  getRallyOffsetY(): number;
}

export interface AudioItemConfig {
  getAudioId(): number | null;

  getPitchCentsMin(): number;

  getPitchCentsMax(): number;

  getVolumeMin(): number;

  getVolumeMax(): number;
}

export type WeaponKind = "PROJECTILE" | "LIGHTNING" | "ENERGY_BEAM";

export interface WeaponType {
  getImpactParticleSystemId(): number | null;

  getProjectileSpeed(): number | null;

  getTrailParticleSystemConfigId(): number | null;

  getMuzzleFlashAudioConfig(): AudioItemConfig | null;

  getImpactAudioConfig(): AudioItemConfig | null;

  getWeaponKind(): WeaponKind | null;

  getLightningDurationMs(): number | null;

  checkItemTypeDisallowed(targetItemTypeId: number): boolean;
}

export interface HarvesterType {
}

// ---------- Quest ----------

export enum Tip {
  BUILD = 'BUILD',
  FABRICATE = 'FABRICATE',
  HARVEST = 'HARVEST',
  ATTACK = 'ATTACK',
  /** Crossing the water, one per step: the actor is the unit that crosses (tip-decision.ts). */
  LOAD = 'LOAD',
  SAIL = 'SAIL',
  UNLOAD = 'UNLOAD',
  /** Selling a building to move the base (level 9); the actor is the building. */
  SELL = 'SELL',
}

export interface TipConfig {
  getTipString(): string;

  getActorItemTypeId(): number;

  /** Whether the tip asks for a group of the actor before the command. */
  isGroup(): boolean;
}

export interface QuestDescriptionConfig {
  getId(): number;

  getInternalName(): string;

  getTipConfig(): TipConfig | null;
}

export interface QuestConfig extends QuestDescriptionConfig {
  getConditionConfig(): ConditionConfig | null
}

export interface QuestProgressInfo {
  getCount(): number | null;

  toTypeCountAngular(): number[][]; // Key Item Type, Value count

  getSecondsRemaining(): number | null;

  getBotBasesInformation(): string | null;

}

export interface ConditionConfig {
  getConditionTrigger(): ConditionTrigger;

  getComparisonConfig(): ComparisonConfig;
}

export interface ComparisonConfig {
  getCount(): number | null;

  toTypeCountAngular(): number[][]; // Key Item Type, Value count

  getTimeSeconds(): number | null;

  getPlaceConfig(): PlaceConfig | null;

  /** The bots whose items count (QUEST_COMPARISON_BOT), null for any. */
  getBotIdsAngular?(): number[] | null;

  /** Only units and buildings of other players count; bots as well while the progress names bots. */
  isPlayersOnly?(): boolean;
}

// ---------- Renderer ----------
export interface BabylonRenderServiceAccess {
  createTerrainTile(terrainTile: TerrainTile): BabylonTerrainTile;

  createBabylonBaseItem(id: number, baseItemType: BaseItemType, baseId: number, diplomacy: Diplomacy, userName: string): BabylonBaseItem;

  createBabylonResourceItem(id: number, resourceItemType: ResourceItemType): BabylonResourceItem;

  /** A resource is deleted, on or off the screen. Also called for every resource on a reconnect. */
  onResourceDepleted(x: number, y: number, radius: number): void;

  startSpawn(particleSystemId: number | null, spawnAudioId: number | null, x: number, y: number, z: number): void;

  createBabylonBoxItem(id: number, boxItemType: BoxItemType): BabylonBoxItem;

  setViewFieldCenter(x: number, y: number): void;

  runRenderer(): void;

  showOutOfViewMarker(markerConfig: MarkerConfig | null, angle: number): void;

  showPlaceMarker(placeConfig: PlaceConfig | null, markerConfig: MarkerConfig | null): void;

  disposeOutOfViewItem(id: number): void;

  /** Called by the game engine once per simulation tick (~100ms). Feeds the F8 perf overlay's
   *  authoritative tick-rate curve. clientTickMs = main-thread time spent applying the tick. */
  onGameEngineTick(clientTickMs: number): void;

  reportEngineError(reason: string): void;

  /** A point the start passed through, once per session, so its absence can be read. The startup
   *  tasks stop at RUN_GAME and everything between that and the placer is unmeasured. */
  reportStartupStage(stage: string, detail: string | null): void;

  /** Reports terrain-tile timing to the F8 perf overlay: workerMs = worker generation time,
   *  clientMs = main-thread Babylon mesh-build time (the scroll-stutter source). */
  onTerrainTileBuilt(workerMs: number, clientMs: number): void;
}

export interface TerrainTile {
  getGroundHeightMap(): Uint16Array;

  /** Per node: high byte sky visibility (255 open), low byte curvature (128 flat). Null if not computed. */
  getGroundRelief(): Uint16Array | null;

  getGroundConfigId(): number;

  getTerrainTileObjectLists(): TerrainTileObjectList[];

  getBabylonDecals(): BabylonDecal[];

  getBotGrounds(): BotGround[];

  getIndex(): Index;
}

export interface BabylonDecal {
  babylonMaterialId: number;
  xPos: number;
  yPos: number;
  xSize: number;
  ySize: number;
}

export interface BotGround {
  height: number;
  positions: DecimalPosition[];
  botGroundSlopeBoxes: BotGroundSlopeBox[];
}

export interface BotGroundSlopeBox {
  xPos: number;
  yPos: number;
  height: number;
  yRot: number;
  zRot: number;
}

export enum Diplomacy {
  OWN = "OWN",
  OWN_PLACER = "OWN_PLACER",
  FRIEND = "FRIEND",
  ENEMY = "ENEMY",
  RESOURCE = "RESOURCE",
  BOX = "BOX",
}

export enum TerrainType {
  LAND = "LAND",
  WATER = "WATER",
  LAND_COAST = "LAND_COAST",
  WATER_COAST = "WATER_COAST",
  BLOCKED = "BLOCKED",
}

export interface MarkerConfig {
  radius: number;
  nodesMaterialId: number | null;
  placeNodesMaterialId: number | null;
  outOfViewNodesMaterialId: number | null;
  outOfViewSize: number;
  outOfViewDistanceFromCamera: number;
}

export interface TerrainTileObjectList {
  terrainObjectModels: TerrainObjectModel[];
  terrainObjectConfigId: number;
}

export interface TerrainObjectModel {
  terrainObjectId: number;
  position: Vertex;
  scale: Vertex | null;
  rotation: Vertex | null;
}

export interface Polygon2D {
  toCornersAngular(): DecimalPosition[];
}

export interface PlaceConfig {
  getPolygon2D(): Polygon2D | null;

  getPosition(): DecimalPosition | null;

  toRadiusAngular(): number;
}

export interface BabylonTerrainTile {
  addToScene(): void;

  removeFromScene(): void;

  dispose(): void;
}

export interface BabylonItem {
  getId(): number;

  dispose(): void;

  removeFromView(): void;

  getPosition(): Vertex | null;

  setPosition(position: Vertex): void;

  getAngle(): number;

  setAngle(angle: number): void;

  isEnemy(): boolean;

  select(active: boolean): void;

  hover(active: boolean): void;

  mark(markerConfig: MarkerConfig | null): void;
}

export interface BabylonBaseItem extends BabylonItem {
  getBaseItemType(): BaseItemType;

  setHealth(health: number): void;

  setBuildingPosition(buildingPosition: DecimalPosition | null): void;

  setHarvestingPosition(harvestingPosition: DecimalPosition | null): void;

  setBuildup(buildup: number): void;

  setConstructing(progress: number, constructingBaseItemTypeId: number): void;

  setFactoryRallyPoint(rallyPoint: DecimalPosition | null): void;

  setIdle(idle: boolean): void;

  onProjectileFired(tagetSyncBaseItemId: number, targetPosition: DecimalPosition): void;

  onExplode(): void;

  updateUserName(userName: string): void;

  getBaseId(): number;

  setTurretAngle(turretAngle: number): void;

  /** The unit went into a transporter: shows it and disposes the item. */
  enterContainer(): void;

  /** The unit, just created and positioned, came out of a transporter. */
  leaveContainer(): void;
}

export interface BabylonResourceItem extends BabylonItem {

}

export interface BabylonBoxItem extends BabylonItem {

}

// ---------- Item Cockpit ----------
export enum RadarState {
  NONE = "NONE",
  NO_POWER = "NO_POWER",
  WORKING = "WORKING",
}

export interface MainCockpit {
  show(): void;

  hide(): void;

  displayResources(resources: number): void;

  displayXps(xp: number, xp2LevelUp: number): void;

  displayLevel(levelNumber: number): void;

  displayItemCount(itemCount: number, usedHouseSpace: number, houseSpace: number): void;

  displayEnergy(consuming: number, generating: number): void;

  /** The own factories and building sites that stand still for lack of Razarion, ids comma separated. See MainCockpit.displayFactoryWaitingForRazarion (Java). */
  displayFactoryWaitingForRazarion(factoryIds: string): void;

  /** The own radars while the base lacks power for them, ids comma separated. See MainCockpit.displayRadarsWithoutPower (Java). */
  displayRadarsWithoutPower(radarIds: string): void;

  showRadar(radarState: RadarState): void;

  blinkAvailableUnlock(show: boolean): void

  /** A level was reached that allows something the one before it did not. See MainCockpitService. */
  techTreeHasNews(): void

  /** The server refused to build this item type where it was placed. See MainCockpit.buildRejected (Java). */
  buildRejected(itemTypeId: number): void;

  /** The server gave a unit to a player who had no way left to Razarion. See MainCockpit.unitGiven (Java). */
  unitGiven(itemTypeId: number): void;

  /** Neither a Builder nor a Factory is left; false takes the offer back. See MainCockpit.offerNewBase (Java). */
  offerNewBase(offer: boolean): void;

  clean(): void;
}

export interface QuestCockpit {
  showQuestSideBar(questDescriptionConfig: QuestDescriptionConfig | null, showQuestSelectionButton: boolean): void;

  setShowQuestInGameVisualisation(): void;

  onQuestProgress(questProgressInfo: QuestProgressInfo | null): void;
}

export interface InGameQuestVisualizationService {
  setVisible(visible: boolean): void;
  getActiveQuestPlaceConfig(): PlaceConfig | null;
}

export interface ChatCockpit {
  onMessage(chatMessage: ChatMessage): void;

  /** A sign over somebody's unit (JsChatCockpit.onEmote) - see EmoteService. */
  onEmote(emote: EmoteEvent): void;
}

/** Plain fields (JsChatCockpit.onEmote), like ChatMessage. */
export interface EmoteEvent {
  emote: string;
  syncItemId: number;
  baseId: number;
  name: string | null;
  x: number;
  y: number;
  reply: boolean;
}

/** Plain fields (JsChatCockpit): a Java object would reach JS opaque under WASM-GC. */
export interface ChatMessage {
  userName: string;
  message: string;
  instagramUrl: string | null;
  /** Epoch milliseconds, or null. */
  timestamp: number | null;
}

export interface BaseItemPlacerPresenter {
  activate(baseItemPlacer: BaseItemPlacer): void;

  deactivate(): void;
}

export interface BaseItemPlacer {
  getModel3DId(): number;

  getRelativeItemPositions(): DecimalPosition[];

  getSpawnAudioId(): number | null;

  isPositionValid(): boolean;

  /** Why the position is invalid, empty string if it is valid. Shown instead of the generic hint. */
  getErrorText(): string;

  isPlayBuildSound(): boolean;

  getEnemyFreeRadius(): number;

  onMove(xTerrainPosition: number, yTerrainPosition: number): void;

  onPlace(xTerrainPosition: number, yTerrainPosition: number): void;

  /** Report a click on a red position - the click is swallowed, this is the only trace it leaves. */
  onInvalidPlaceAttempt(): void;

  /** The item type being placed - the base's builder for the start placer, the building otherwise. */
  getBaseItemTypeId(): number;

  isCanBeCanceled(): boolean;

  cancel(): void;

  hasRallyPoint(): boolean;

  getRallyOffsetX(): number;

  getRallyOffsetY(): number;

  getRallyRadius(): number;

  /** A valid spot to open on instead of the screen centre (the unload placer); null = none. */
  getOpenPosition(): DecimalPosition | null;
}

// ---------- Inventory ----------
export interface BoxContent {
  toInventoryItemArray(): InventoryItem[];

  getCrystals(): number;
}

export interface InventoryItem {
  getId(): number;

  getInternalName(): string;

  getI18nName(): I18nString | null;

  getRazarion(): number | null;

  getBaseItemTypeId(): number | null;

  getBaseItemTypeCount(): number;

  getImageId(): number | null;

  getCrystalCost(): number | null;

  getInventoryArtifactCosts(): InventoryArtifactCount[];
}

export interface InventoryArtifact {
  getId(): number;

  getInternalName(): string;

  getI18nName(): I18nString | null;

  getImageId(): number | null;

  getRareness(): string | null;

  getHtmlColor(): string;

  getCrystalCost(): number | null;
}

export interface InventoryArtifactCount {
  getInventoryArtifactId(): number | null;

  getCount(): number;
}

export interface InventoryTypeService {
  getInventoryItem(id: number): InventoryItem

  getInventoryArtifact(id: number): InventoryArtifact

  getInventoryItems(): InventoryItem[]

  getInventoryArtifacts(): InventoryArtifact[]
}

export interface InventoryUiService {
  useItem(inventoryItem: InventoryItem): void;

  useItemById(inventoryItemId: number): void;
}

export interface TerrainUiService {

  getTerrainType(x: number, y: number): TerrainType

  requestTerrainTypeOrdinals(tileX: number, tileY: number, callback: () => void): void
}

// ---------- ResourceUiService ----------

export interface ResourceUiService {
  /**
   * Returns the position of the nearest resource to the given position.
   * This searches ALL resources, not just visible ones.
   */
  getNearestResourcePosition(fromX: number, fromY: number): Vertex | null;
}

// ---------- BoxUiService ----------

export interface BoxUiService {
  /**
   * Returns the position of the nearest box to the given position.
   * This searches ALL boxes, not just visible ones.
   */
  getNearestBoxPosition(fromX: number, fromY: number): Vertex | null;
}

// ---------- Dialog ----------

export interface ModelDialogPresenter {
  showLevelUp(): void;

  showQuestPassed(): void;

  showAllQuestsCompleted(): void;

  showBaseLost(): void;

  showBoxPicked(boxContent: BoxContent): void;

  showUseInventoryItemLimitExceeded(baseItemType: BaseItemType): void;

  showUseInventoryHouseSpaceExceeded(): void;

  showRegisterDialog(): void;

  showSetUserNameDialog(): void;
}

/**
 * The level reached belongs to a planet another server runs (docs/game-design/planet-split.md).
 * Shows where the player goes and reloads when he takes off.
 */
export interface PlanetChangePresenter {
  /** @param planetPath the path of the new planet's server ("" for the root), null if it is not known. */
  onPlanetChange(planetPath: string | null): void;
}

/**
 * Tells the player that the server itself (not just the planet) is restarting.
 * The countdown is non-blocking — the game keeps running until the connection actually drops.
 */
export interface ServerRestartPresenter {
  /** A restart was announced. Shows a countdown banner. */
  onServerRestartAnnounced(seconds: number): void;

  /** The announced restart is off again (e.g. aborted deployment). Hides the banner. */
  onServerRestartCancelled(): void;

  /**
   * The connection is gone. Shows a blocking overlay and reloads once the server is back.
   * @param serverRestarting true if a restart was announced beforehand
   */
  onServerUnavailable(serverRestarting: boolean): void;
}

export interface ObjectNameId {
  id: number;
  internalName: string;

  toString(): string;
}

export interface TerrainObjectPosition {
  getId(): number;

  setId(id: number): void;

  getTerrainObjectConfigId(): number;

  setTerrainObjectConfigId(terrainObjectConfigId: number): void;

  getPosition(): DecimalPosition;

  setPosition(position: DecimalPosition): void;

  getScale(): Vertex;

  setScale(scale: Vertex): void;

  getRotation(): Vertex;

  setRotation(rotation: Vertex): void;

  getOffset(): Vertex;

  setOffset(offset: Vertex): void;
}

export interface ImageGalleryItem {
  id: number;
  size: number;
  type: string;
  internalName: string
}
