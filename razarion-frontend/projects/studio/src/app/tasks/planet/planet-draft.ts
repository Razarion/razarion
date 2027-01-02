import {
  BotConfig,
  BotType,
  BoxRegionConfig,
  ConditionTrigger,
  PlaceConfig,
  QuestConfig,
  ResourceRegionConfig,
  ServerGameEngineConfig,
  ServerLevelQuestConfig,
  StartRegionConfig
} from '../../../../../../src/app/generated/razarion-share';
import {Point, selfIntersections} from '../../../../../../src/app/editor/region-map/region-map-model';
import {placeCenter} from '../../../../../../src/app/editor/region-map/quest-route';
import {sameValue} from '../../../../../../src/app/editor/region-map/config-merge';

/**
 * The content of a planet while it is edited. A config is never changed in place: every edit makes a new one that
 * shares what was not touched, so that undo is the config before, and what is unsaved is the difference to the one read.
 * New quests, groups and bots have negative ids until they are saved. Pure data.
 */

export type Layer = 'start' | 'resource' | 'box' | 'bot' | 'quest';
export type RegionKind = 'start' | 'resource' | 'box';
export const REGION_KINDS: RegionKind[] = ['start', 'resource', 'box'];
export type Region = StartRegionConfig | ResourceRegionConfig | BoxRegionConfig;
type Config = ServerGameEngineConfig;

const LISTS = {
  start: 'startRegionConfigs',
  resource: 'resourceRegionConfigs',
  box: 'boxRegionConfigs',
  bot: 'botConfigs'
} as const;

/** A place somewhere in the config */
export interface PlaceRef {
  layer: Layer;
  id: number;
  field: 'region' | 'realm' | 'campRegion' | 'placeConfig' | 'place' | 'spreadPlace';
  /** Of a bot item: its rage state and its index there */
  state?: number;
  item?: number;
}

/** A region with its kind: one of the last three is the entry itself */
export interface RegionRef {
  layer: RegionKind;
  entry: Region;
  start?: StartRegionConfig;
  resource?: ResourceRegionConfig;
  box?: BoxRegionConfig;
}

export interface Change {
  layer: Layer;
  id: number | null;
  name: string;
}

export function samePlace(a: PlaceRef | null, b: PlaceRef | null): boolean {
  return !!a && !!b && sameValue(a, b);
}

// ===== Reading =====

export function listOf(config: Config, layer: Exclude<Layer, 'quest'>): { id: number | null, internalName: string }[] {
  return config[LISTS[layer]] ?? [];
}

export function questGroup(config: Config, questId: number): ServerLevelQuestConfig | null {
  return config.serverLevelQuestConfigs.find(g => g.questConfigs.some(q => q.id === questId)) ?? null;
}

export function findQuest(config: Config, questId: number): QuestConfig | null {
  return questGroup(config, questId)?.questConfigs.find(q => q.id === questId) ?? null;
}

export function findBot(config: Config, botId: number): BotConfig | null {
  return config.botConfigs.find(b => b.id === botId) ?? null;
}

export function findRegion(config: Config, layer: Layer, id: number | null): RegionRef | null {
  const kind = REGION_KINDS.find(k => k === layer);
  const entry = kind && listOf(config, kind).find(r => r.id === id) as Region | undefined;
  return entry ? {layer: kind, entry, [kind]: entry} : null;
}

/** The object that has the place as its field */
function holder(config: Config, ref: PlaceRef): any {
  switch (ref.layer) {
    case 'quest':
      return findQuest(config, ref.id)?.conditionConfig?.comparisonConfig;
    case 'bot': {
      const bot = findBot(config, ref.id);
      return ref.item === undefined ? bot : bot?.botEnragementStateConfigs[ref.state!]?.botItems[ref.item];
    }
    default:
      return listOf(config, ref.layer).find(r => r.id === ref.id);
  }
}

export function getPlace(config: Config, ref: PlaceRef): PlaceConfig | null {
  return holder(config, ref)?.[ref.field] ?? null;
}

/** Where 0/0 of the place is on the map: of a region bot's realm and items a camp in the middle of its region */
export function originOf(config: Config, ref: PlaceRef): Point {
  const bot = ref.layer === 'bot' && ref.field !== 'campRegion' ? findBot(config, ref.id) : null;
  return bot ? botOrigin(bot) : {x: 0, y: 0};
}

export function botOrigin(bot: BotConfig): Point {
  const center = bot.type === BotType.REGION ? placeCenter(bot.campRegion) : null;
  return center ? {x: Math.round(center.x), y: Math.round(center.y)} : {x: 0, y: 0};
}

// ===== Editing =====

function replace<T extends { id: number | null }>(list: T[], id: number, edit: (entry: T) => void): T[] {
  return list.map(entry => {
    if (entry.id !== id) {
      return entry;
    }
    const copy = structuredClone(entry);
    edit(copy);
    return copy;
  });
}

export function editBot(config: Config, id: number, edit: (bot: BotConfig) => void): Config {
  return {...config, botConfigs: replace(config.botConfigs, id, edit)};
}

export function editRegion(config: Config, layer: RegionKind, id: number, edit: (region: any) => void): Config {
  return {...config, [LISTS[layer]]: replace(config[LISTS[layer]] as any[], id, edit)};
}

export function addRegion(config: Config, layer: RegionKind, region: Region): Config {
  return {...config, [LISTS[layer]]: [...listOf(config, layer), region]};
}

export function deleteRegion(config: Config, layer: RegionKind, id: number): Config {
  return {...config, [LISTS[layer]]: listOf(config, layer).filter(r => r.id !== id)};
}

export function newRegion(layer: RegionKind, id: number): Region {
  const common = {id, internalName: `New ${layer} region`, region: null};
  switch (layer) {
    case 'start':
      return {...common, minimalLevelId: null, noBaseViewPosition: null, findFreePosition: false, positionRadius: null, positionMaxItems: null, spawnPositions: []};
    case 'resource':
      return {...common, count: 1, minDistanceToItems: 1, resourceItemTypeId: null, evenlyDistributed: false};
    case 'box':
      return {...common, count: 1, minDistanceToItems: 1, boxItemTypeId: null, minInterval: 30, maxInterval: 30};
  }
}

export function editQuest(config: Config, id: number, edit: (quest: QuestConfig) => void): Config {
  return editGroups(config, group => group.questConfigs.some(q => q.id === id)
    ? {...group, questConfigs: replace(group.questConfigs, id, edit)} : group);
}

function editGroups(config: Config, edit: (group: ServerLevelQuestConfig) => ServerLevelQuestConfig): Config {
  return {...config, serverLevelQuestConfigs: config.serverLevelQuestConfigs.map(edit)};
}

export function setPlace(config: Config, ref: PlaceRef, place: PlaceConfig | null): Config {
  const set = (entry: any, next: Config) => {
    entry[ref.field] = place;
    return next;
  };
  switch (ref.layer) {
    case 'quest':
      return editQuest(config, ref.id, q => set(q.conditionConfig.comparisonConfig, config));
    case 'bot':
      return editBot(config, ref.id, b => set(ref.item === undefined ? b : b.botEnragementStateConfigs[ref.state!].botItems[ref.item], config));
    default:
      return editRegion(config, ref.layer, ref.id, r => set(r, config));
  }
}

/** A free id for something new */
export function newId(config: Config): number {
  const ids = [
    ...config.botConfigs.map(b => b.id),
    ...REGION_KINDS.flatMap(layer => listOf(config, layer).map(r => r.id ?? 0)),
    ...config.serverLevelQuestConfigs.flatMap(g => [g.id ?? 0, ...g.questConfigs.map(q => q.id)])
  ];
  return Math.min(0, ...ids) - 1;
}

/** Behind the given quest of the group, otherwise at its end */
export function addQuest(config: Config, groupId: number | null, quest: QuestConfig, behindId?: number): Config {
  return editGroups(config, group => {
    if (group.id !== groupId) {
      return group;
    }
    const questConfigs = [...group.questConfigs];
    const index = questConfigs.findIndex(q => q.id === behindId);
    questConfigs.splice(index < 0 ? questConfigs.length : index + 1, 0, quest);
    return {...group, questConfigs};
  });
}

export function deleteQuest(config: Config, id: number): Config {
  return editGroups(config, group => group.questConfigs.some(q => q.id === id)
    ? {...group, questConfigs: group.questConfigs.filter(q => q.id !== id)} : group);
}

/** Earlier (-1) or later (1) in its level; the same config if it is the first or last one */
export function shiftQuest(config: Config, id: number, by: number): Config {
  const group = questGroup(config, id);
  const from = group?.questConfigs.findIndex(q => q.id === id) ?? -1;
  if (!group || !group.questConfigs[from + by]) {
    return config;
  }
  const questConfigs = [...group.questConfigs];
  [questConfigs[from], questConfigs[from + by]] = [questConfigs[from + by], questConfigs[from]];
  return editGroups(config, g => g === group ? {...group, questConfigs} : g);
}

/** The quests that name the bot */
export function questsOfBot(config: Config, botId: number): QuestConfig[] {
  return config.serverLevelQuestConfigs.flatMap(g => g.questConfigs)
    .filter(q => q.conditionConfig?.comparisonConfig?.botIds?.includes(botId));
}

/** The quests that are to be done in the start region */
export function questsOfStartRegion(config: Config, id: number): QuestConfig[] {
  return config.serverLevelQuestConfigs.flatMap(g => g.questConfigs)
    .filter(q => q.conditionConfig?.comparisonConfig?.startRegionId === id);
}

export function movePlace(place: PlaceConfig, dx: number, dy: number): PlaceConfig {
  const move = (p: Point) => ({x: p.x + dx, y: p.y + dy});
  return {
    ...place,
    position: place.position && move(place.position),
    polygon2D: place.polygon2D && {corners: place.polygon2D.corners.map(move), lines: []}
  };
}

/** Moves a place; with the realm of an outpost everything that stands in it */
export function movePlaceRef(config: Config, ref: PlaceRef, dx: number, dy: number): Config {
  const bot = ref.layer === 'bot' ? findBot(config, ref.id) : null;
  if (bot && bot.type !== BotType.REGION && ref.field === 'realm') {
    return editBot(config, bot.id, b => {
      const moved = (place: PlaceConfig | null) => place && movePlace(place, dx, dy);
      b.realm = moved(b.realm);
      b.botEnragementStateConfigs.forEach(state => state.botItems.forEach(item => {
        item.place = moved(item.place);
        item.spreadPlace = moved(item.spreadPlace);
      }));
      b.groundBoxPositions = (b.groundBoxPositions ?? []).map(p => ({x: p.x + dx, y: p.y + dy}));
      b.botGroundSlopeBoxes = (b.botGroundSlopeBoxes ?? []).map(s => ({...s, xPos: s.xPos + dx, yPos: s.yPos + dy}));
    });
  }
  const place = getPlace(config, ref);
  return place ? setPlace(config, ref, movePlace(place, dx, dy)) : config;
}

/** The ids the server gave to new bots, also where quests name them */
export function replaceBotIds(config: Config, ids: Map<number, number>): Config {
  return {
    ...config,
    botConfigs: config.botConfigs.map(b => ids.has(b.id) ? {...b, id: ids.get(b.id)!} : b),
    serverLevelQuestConfigs: config.serverLevelQuestConfigs.map(group => ({
      ...group,
      questConfigs: group.questConfigs.map(q => {
        const comparison = q.conditionConfig?.comparisonConfig;
        return comparison?.botIds?.some(id => ids.has(id))
          ? {...q, conditionConfig: {...q.conditionConfig, comparisonConfig: {...comparison, botIds: comparison.botIds.map(id => ids.get(id) ?? id)}}}
          : q;
      })
    }))
  };
}

// ===== What is unsaved =====

/** Entries that are shared by both configs are skipped without a look into them */
function changedIds(original: { id: number | null }[], draft: { id: number | null }[]): Set<number | null> {
  const before = new Map(original.map(o => [o.id, o]));
  const ids = new Set<number | null>();
  for (const entry of draft) {
    const old = before.get(entry.id);
    before.delete(entry.id);
    if (!old || (old !== entry && !sameValue(old, entry))) {
      ids.add(entry.id);
    }
  }
  before.forEach((_, id) => ids.add(id));
  return ids;
}

export function changesOf(original: Config, draft: Config, levelName: (levelId: number | null) => string): Change[] {
  if (original === draft) {
    return [];
  }
  const changes: Change[] = [];
  for (const layer of ['start', 'resource', 'box', 'bot'] as const) {
    const before = listOf(original, layer);
    const now = listOf(draft, layer);
    if (before !== now) {
      changedIds(before, now).forEach(id => {
        const entry = now.find(e => e.id === id);
        const name = (entry ?? before.find(e => e.id === id)!).internalName || layer;
        changes.push({layer, id, name: entry ? name : `${name} (deleted)`});
      });
    }
  }
  const quests = (config: Config) => config.serverLevelQuestConfigs.flatMap(g => g.questConfigs);
  const now = quests(draft);
  const questIds = changedIds(quests(original), now);
  questIds.forEach(id => changes.push({
    layer: 'quest', id, name: (id ?? 0) < 0 ? 'new quest' : `quest ${id}${now.some(q => q.id === id) ? '' : ' (deleted)'}`
  }));
  const groupIds = new Set([...original.serverLevelQuestConfigs, ...draft.serverLevelQuestConfigs].map(g => g.id));
  for (const id of groupIds) {
    const before = original.serverLevelQuestConfigs.find(g => g.id === id);
    const after = draft.serverLevelQuestConfigs.find(g => g.id === id);
    // Only the quests in both: a new or deleted one is listed already
    const order = (a?: ServerLevelQuestConfig, b?: ServerLevelQuestConfig) =>
      (a?.questConfigs ?? []).map(q => q.id).filter(q => b?.questConfigs.some(o => o.id === q));
    if (!before || !after) {
      changes.push({layer: 'quest', id: null, name: `level ${levelName((after ?? before)!.minimalLevelId)} (${after ? 'new' : 'deleted'})`});
    } else if (!sameValue(order(before, after), order(after, before))) {
      changes.push({layer: 'quest', id: null, name: `order of level ${levelName(after.minimalLevelId)}`});
    }
  }
  return changes;
}

// ===== Checks before saving =====

/** What of the comparison the server looks at, by trigger (QuestService.createAbstractComparison) */
export type ConditionField = 'count' | 'typeCount' | 'includeExisting' | 'botIds' | 'playersOnly' | 'timeSeconds';
const TYPES_OR_COUNT: ConditionField[] = ['typeCount', 'count'];
export const CONDITION_FIELDS: Record<string, ConditionField[]> = {
  [ConditionTrigger.SYNC_ITEM_KILLED]: [...TYPES_OR_COUNT, 'botIds', 'playersOnly'],
  [ConditionTrigger.SYNC_ITEM_CREATED]: [...TYPES_OR_COUNT, 'includeExisting'],
  [ConditionTrigger.SELL]: [...TYPES_OR_COUNT, 'includeExisting'],
  [ConditionTrigger.SYNC_ITEM_POSITION]: [...TYPES_OR_COUNT, 'timeSeconds'],
  [ConditionTrigger.SYNC_ITEM_LOADED]: ['typeCount', 'timeSeconds'],
  [ConditionTrigger.LOADED_CONTAINER_POSITION]: ['typeCount', 'timeSeconds'],
  [ConditionTrigger.HARVEST]: ['count'],
  [ConditionTrigger.BASE_KILLED]: ['count'],
  [ConditionTrigger.BOX_PICKED]: ['count'],
  [ConditionTrigger.UNLOCKED]: ['count'],
  [ConditionTrigger.INVENTORY_ITEM_PLACED]: ['count']
};

export interface Problems {
  /** The server would refuse it, or the quest could not run */
  errors: string[];
  /** Possible, but hardly meant */
  warnings: string[];
}

/** Of the changed entries only: what is old and odd must not be in the way of saving something else */
export function problemsOf(original: Config, draft: Config, changes: Change[]): Problems {
  const errors: string[] = [];
  const warnings: string[] = [];
  const crossing = (place: PlaceConfig | null | undefined, name: string) => {
    const corners = place?.polygon2D?.corners;
    if (corners && selfIntersections(corners) > 0) {
      warnings.push(`${name}: edges cross`);
    }
  };
  for (const change of changes) {
    const {layer, id, name} = change;
    if (id === null) {
      continue;
    }
    if (layer === 'quest') {
      const quest = findQuest(draft, id);
      if (quest) {
        questProblems(quest, draft, name, errors, warnings);
        crossing(quest.conditionConfig?.comparisonConfig?.placeConfig, name);
      }
    } else if (layer === 'bot') {
      const bot = findBot(draft, id);
      if (bot) {
        const before = findBot(original, id);
        const old: string[] = [];
        if (before) {
          botProblems(before, name, [], old);
        }
        const now: string[] = [];
        botProblems(bot, name, errors, now);
        warnings.push(...now.filter(w => !old.includes(w)));
        crossing(bot.realm, name);
        crossing(bot.campRegion, name);
      } else {
        const quests = questsOfBot(draft, id);
        if (quests.length > 0) {
          errors.push(`${name}: still named by quest ${quests.map(q => q.id).join(', ')}`);
        }
      }
    } else {
      const region = findRegion(draft, layer, id);
      if (region) {
        regionProblems(region, name, errors, warnings);
        crossing(region.entry.region, name);
      } else if (layer === 'start') {
        const quests = questsOfStartRegion(draft, id);
        if (quests.length > 0) {
          errors.push(`${name}: still named by quest ${quests.map(q => q.id).join(', ')}`);
        }
      }
    }
  }
  return {errors, warnings};
}

function regionProblems(region: RegionRef, name: string, errors: string[], warnings: string[]): void {
  if (!region.entry.region) {
    errors.push(`${name}: no region`);
  }
  if (region.start && region.start.minimalLevelId == null) {
    errors.push(`${name}: no level`);
  }
  if (region.start?.findFreePosition && (region.start.positionRadius == null || region.start.positionMaxItems == null)) {
    warnings.push(`${name}: a free position needs the metres and the number of items`);
  }
  if (region.resource && region.resource.resourceItemTypeId == null) {
    errors.push(`${name}: no resource`);
  }
  if (region.box && region.box.boxItemTypeId == null) {
    errors.push(`${name}: no box`);
  }
  if (region.box && region.box.minInterval > region.box.maxInterval) {
    errors.push(`${name}: the shortest interval is longer than the longest`);
  }
}

function questProblems(quest: QuestConfig, config: Config, name: string, errors: string[], warnings: string[]): void {
  const trigger = quest.conditionConfig?.conditionTrigger;
  const comparison = quest.conditionConfig?.comparisonConfig;
  if (!trigger || !comparison) {
    errors.push(`${name}: no trigger`);
    return;
  }
  const fields = CONDITION_FIELDS[trigger] ?? [];
  const hasTypes = Object.keys(comparison.typeCount ?? {}).length > 0;
  if (!(fields.includes('typeCount') && hasTypes) && !(fields.includes('count') && comparison.count)) {
    errors.push(`${name}: ${fields.includes('count') ? 'no count' : 'no units'}`);
  }
  if (trigger === ConditionTrigger.SYNC_ITEM_POSITION || trigger === ConditionTrigger.LOADED_CONTAINER_POSITION) {
    if (!comparison.placeConfig && comparison.startRegionId == null) {
      errors.push(`${name}: no place`);
    }
  }
  if (comparison.botIds?.some(id => !findBot(config, id))) {
    errors.push(`${name}: names a bot that is deleted`);
  }
  if (comparison.playersOnly && comparison.botIds?.length) {
    warnings.push(`${name}: bots are named, but only other players count`);
  }
}

function botProblems(bot: BotConfig, name: string, errors: string[], warnings: string[]): void {
  const items = bot.botEnragementStateConfigs.flatMap(s => s.botItems);
  if (items.some(i => i.baseItemTypeId == null)) {
    errors.push(`${name}: a unit without a type`);
  }
  if (items.some(i => i.count < 1)) {
    warnings.push(`${name}: a unit with count 0`);
  }
  if (items.length === 0) {
    warnings.push(`${name}: no units`);
  }
  if (bot.type === BotType.REGION && !bot.campRegion) {
    warnings.push(`${name}: no camp region`);
  }
  if (!bot.realm) {
    warnings.push(`${name}: no realm`);
  }
  // The bot would set up its units again and again without a pause
  if (items.some(i => !i.noRebuild && !i.rePopTime)) {
    warnings.push(`${name}: a unit comes back at once (re-pop 0)`);
  }
}
