import {
  BotConfig,
  BotType,
  ConditionTrigger,
  PlaceConfig,
  QuestConfig,
  ServerGameEngineConfig,
  StartRegionConfig
} from '../../generated/razarion-share';
import {questConditionText} from '../../backend/tracking-container/quest-condition-text';
import {isInsidePolygon, Point} from './region-map-model';

/**
 * The way of the player over the planet: every quest in the order it is given, with the place it leads to.
 * Pure data, as region-map-model.
 *
 * Only some quests carry a place. For the others it is worked out from what the quest asks for: the bot it
 * names, the nearest bot that has the unit to destroy, the nearest resource or box region - and for everything
 * that is built or unlocked the base, which is not a stop on the way.
 */

/** place: the quest's own place, bot/region: worked out, base: at the player's base, unknown: no idea */
export type QuestStepKind = 'place' | 'bot' | 'region' | 'base' | 'unknown';

export interface QuestStep {
  quest: QuestConfig;
  /** 0 for a group without a level */
  level: number;
  /** Position within its level, from 1 */
  number: number;
  title: string;
  kind: QuestStepKind;
  position: Point | null;
  /** Where, in words: the bot, the region or "Base" */
  where: string;
  /** The bots the quest is about: the ones it names, or the nearest one that fits */
  botIds: number[];
}

export function collectQuestRoute(config: ServerGameEngineConfig,
                                  levelNumbers: Map<number, number>,
                                  itemTypeNames: Map<number, string>): QuestStep[] {
  const groups = (config.serverLevelQuestConfigs ?? [])
    .map(group => ({group, level: group.minimalLevelId != null ? levelNumbers.get(group.minimalLevelId) ?? 0 : 0}))
    .sort((a, b) => a.level - b.level);

  const steps: QuestStep[] = [];
  const counts = new Map<number, number>();
  let last: Point | null = null;
  let base: Base | null = null;
  let baseRegion: StartRegionConfig | null = null;
  for (const {group, level} of groups) {
    const region = startRegionConfigForLevel(config, levelNumbers, level);
    if (region && region !== baseRegion) {
      baseRegion = region;
      base = basePosition(region, last);
    }
    for (const quest of group.questConfigs ?? []) {
      const number = (counts.get(level) ?? 0) + 1;
      counts.set(level, number);
      const target = questTarget(quest, config, last ?? base?.position ?? null, base);
      steps.push({
        quest, level, number,
        title: questConditionText(quest.conditionConfig, itemTypeNames) || quest.internalName || (quest.id > 0 ? `Quest ${quest.id}` : 'New quest'),
        ...target
      });
      if (target.position && target.kind !== 'base') {
        last = target.position;
      }
    }
  }
  return steps;
}

/** The stops of the line on the map: everything but the base. null = all levels. */
export function routeStops(steps: QuestStep[], level: number | null): QuestStep[] {
  return steps.filter(s => s.position && s.kind !== 'base' && (level === null || s.level === level));
}

/** assumed: the region has no spawn points, the player chooses himself where to build */
interface Base {
  position: Point;
  assumed: boolean;
}

type Target = Pick<QuestStep, 'kind' | 'position' | 'where' | 'botIds'>;

function questTarget(quest: QuestConfig, config: ServerGameEngineConfig, from: Point | null, base: Base | null): Target {
  const comparison = quest.conditionConfig?.comparisonConfig;
  const trigger = quest.conditionConfig?.conditionTrigger;
  const bots = config.botConfigs ?? [];
  const namedBotIds = comparison?.botIds ?? [];

  const place = middle(comparison?.placeConfig, from);
  if (place) {
    return {kind: 'place', position: place, where: 'Quest place', botIds: namedBotIds};
  }
  if (namedBotIds.length > 0) {
    const named = bots.filter(b => namedBotIds.includes(b.id));
    const nearest = nearestBot(named, from);
    return nearest
      ? {kind: 'bot', position: nearest.position, where: named.map(b => b.internalName).join(' / '), botIds: namedBotIds}
      : {kind: 'unknown', position: null, where: 'Bot without a place', botIds: namedBotIds};
  }
  switch (trigger) {
    case ConditionTrigger.SYNC_ITEM_KILLED:
    case ConditionTrigger.BASE_KILLED: {
      if (comparison?.playersOnly) {
        return {kind: 'unknown', position: null, where: 'Bases of other players', botIds: []};
      }
      const wanted = Object.keys(comparison?.typeCount ?? {}).map(Number);
      const nearest = nearestBot(bots.filter(b => hasOneOf(b, wanted)), from);
      return nearest
        ? {kind: 'bot', position: nearest.position, where: `${nearest.bot.internalName} (nearest)`, botIds: [nearest.bot.id]}
        : {kind: 'unknown', position: null, where: 'No bot has this', botIds: []};
    }
    case ConditionTrigger.HARVEST:
      return nearestRegion(config.resourceRegionConfigs ?? [], from);
    case ConditionTrigger.BOX_PICKED:
      return nearestRegion(config.boxRegionConfigs ?? [], from);
    default:
      return base
        ? {kind: 'base', position: base.position, where: base.assumed ? 'Base (place assumed)' : 'Base', botIds: []}
        : {kind: 'unknown', position: null, where: 'No start region', botIds: []};
  }
}

/** No type wanted: any bot fits */
function hasOneOf(bot: BotConfig, itemTypeIds: number[]): boolean {
  return itemTypeIds.length === 0 || (bot.botEnragementStateConfigs ?? []).some(state =>
    (state.botItems ?? []).some(item => item.baseItemTypeId != null && itemTypeIds.includes(item.baseItemTypeId)));
}

function nearestBot(bots: BotConfig[], from: Point | null): { bot: BotConfig, position: Point } | null {
  let best: { bot: BotConfig, position: Point } | null = null;
  let bestDistance = Infinity;
  for (const bot of bots) {
    const place = bot.type === BotType.REGION ? bot.campRegion : bot.realm;
    // The camps of a region bot stand anywhere in its region: the point of it that is next on the way
    const position = bot.type === BotType.REGION && from ? nearestPoint(place, from) : middle(place, from);
    if (!position) {
      continue;
    }
    const d = from ? distance(position, from) : 0;
    if (d < bestDistance) {
      best = {bot, position};
      bestDistance = d;
    }
  }
  return best;
}

function nearestRegion(regions: { internalName: string, region: PlaceConfig | null }[], from: Point | null): Target {
  let best: Target = {kind: 'unknown', position: null, where: 'No region', botIds: []};
  let bestDistance = Infinity;
  for (const region of regions) {
    const position = from ? nearestPoint(region.region, from) : placeCenter(region.region);
    const d = position ? (from ? distance(position, from) : 0) : Infinity;
    if (d < bestDistance) {
      best = {kind: 'region', position, where: `${region.internalName} (nearest)`, botIds: []};
      bestDistance = d;
    }
  }
  return best;
}

/** As the server picks it: the highest minimal level that is not above the player's level */
function startRegionConfigForLevel(config: ServerGameEngineConfig, levelNumbers: Map<number, number>, level: number): StartRegionConfig | null {
  let best: StartRegionConfig | null = null;
  let bestLevel = -1;
  for (const region of config.startRegionConfigs ?? []) {
    const minimal = region.minimalLevelId != null ? levelNumbers.get(region.minimalLevelId) : undefined;
    if (minimal !== undefined && minimal <= level && minimal > bestLevel) {
      best = region;
      bestLevel = minimal;
    }
  }
  return best;
}

/** The first spawn point; without one where the player enters the region, coming from his last quest */
function basePosition(region: StartRegionConfig, from: Point | null): Base | null {
  const spawn = region.spawnPositions?.[0];
  if (spawn) {
    return {position: {x: spawn.x, y: spawn.y}, assumed: false};
  }
  const position = from ? nearestPoint(region.region, from) : placeCenter(region.region);
  return position && {position, assumed: true};
}

export function placeCenter(place: PlaceConfig | null | undefined): Point | null {
  const corners = place?.polygon2D?.corners;
  if (corners && corners.length > 2) {
    const xs = corners.map(c => c.x);
    const ys = corners.map(c => c.y);
    return {x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2};
  }
  return place?.position ? {x: place.position.x, y: place.position.y} : null;
}

/** The middle of the place; of a ring, whose middle is outside it, the point nearest to from */
function middle(place: PlaceConfig | null | undefined, from: Point | null): Point | null {
  const center = placeCenter(place);
  const corners = place?.polygon2D?.corners;
  return center && from && corners && corners.length > 2 && !isInsidePolygon(corners, center) ? nearestPoint(place, from) : center;
}

/** The point of the place nearest to from: from itself if it lies inside */
export function nearestPoint(place: PlaceConfig | null | undefined, from: Point): Point | null {
  const corners = place?.polygon2D?.corners;
  if (corners && corners.length > 2) {
    if (isInsidePolygon(corners, from)) {
      return {x: from.x, y: from.y};
    }
    let best: Point | null = null;
    let bestDistance = Infinity;
    corners.forEach((a, i) => {
      const p = nearestOnSegment(from, a, corners[(i + 1) % corners.length]);
      const d = distance(p, from);
      if (d < bestDistance) {
        best = p;
        bestDistance = d;
      }
    });
    return best;
  }
  if (!place?.position) {
    return null;
  }
  const d = distance(place.position, from);
  const radius = place.radius ?? 0;
  if (d <= radius) {
    return {x: from.x, y: from.y};
  }
  const t = radius / d;
  return {x: place.position.x + (from.x - place.position.x) * t, y: place.position.y + (from.y - place.position.y) * t};
}

function nearestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return {x: a.x + t * dx, y: a.y + t * dy};
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
