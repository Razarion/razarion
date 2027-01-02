import {BotConfig, BotItemConfig, ConditionTrigger, QuestConfig} from '../generated/razarion-share';

/** What a new quest, bot or bot item begins with */

export const CONDITION_TRIGGERS: ConditionTrigger[] = [
  ConditionTrigger.SYNC_ITEM_KILLED,
  ConditionTrigger.HARVEST,
  ConditionTrigger.SYNC_ITEM_CREATED,
  ConditionTrigger.BASE_KILLED,
  ConditionTrigger.SYNC_ITEM_POSITION,
  ConditionTrigger.SYNC_ITEM_LOADED,
  ConditionTrigger.LOADED_CONTAINER_POSITION,
  ConditionTrigger.BOX_PICKED,
  ConditionTrigger.INVENTORY_ITEM_PLACED,
  ConditionTrigger.UNLOCKED,
  ConditionTrigger.SELL
];

export function newQuestConfig(id: number): QuestConfig {
  return {
    id,
    internalName: '',
    conditionConfig: {
      conditionTrigger: null,
      comparisonConfig: {
        count: null,
        typeCount: {},
        timeSeconds: null,
        placeConfig: null,
        startRegionId: null,
        botIds: [],
        includeExisting: false,
        playersOnly: false
      }
    },
    xp: 0,
    razarion: 0,
    crystal: 0,
    tipConfig: null,
    switchable: true
  };
}

export function newBotConfig(id: number): BotConfig {
  return {
    id,
    internalName: 'New',
    name: '',
    type: null,
    auxiliaryId: 0,
    npc: false,
    actionDelay: 3000,
    autoAttack: false,
    noBoxDrop: false,
    realm: null,
    minInactiveMs: null,
    maxInactiveMs: null,
    minActiveMs: null,
    maxActiveMs: null,
    botEnragementStateConfigs: [],
    groundBoxEnabled: false,
    groundBoxHeight: null,
    groundBoxPositions: [],
    botGroundSlopeBoxes: [],
    campRegion: null,
    campCount: null,
    campClearance: null,
    campMoveOn: false
  };
}

export function newBotItemConfig(): BotItemConfig {
  return {
    baseItemTypeId: null,
    count: 0,
    createDirectly: false,
    noSpawn: false,
    placeNearCenter: false,
    place: null,
    spreadPlace: null,
    angle: 0,
    moveRealmIfIdle: false,
    idleTtl: null,
    noRebuild: false,
    rePopTime: 0
  };
}
