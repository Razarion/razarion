import {BotType, PlaceConfig, ServerGameEngineConfig} from "../../generated/razarion-share";

/**
 * Pure data side of the region map: which regions the server game engine config holds, as polygons and
 * circles in game coordinates, and which of them cover a point. No Angular, no canvas, so it can be tested.
 */

export type RegionLayer = 'start' | 'resource' | 'box' | 'bot' | 'quest';

export const REGION_LAYERS: { layer: RegionLayer, label: string, color: string }[] = [
  {layer: 'start', label: 'Start regions', color: '#ffd400'},
  {layer: 'resource', label: 'Resource regions', color: '#3fd0ff'},
  {layer: 'box', label: 'Box regions', color: '#ff8a00'},
  {layer: 'bot', label: 'Bot realms / camp regions', color: '#ff3b5c'},
  {layer: 'quest', label: 'Quest places', color: '#b26bff'},
];

export interface Point {
  x: number;
  y: number;
}

export interface RegionCircle {
  center: Point;
  radius: number;
}

export interface RegionFeature {
  layer: RegionLayer;
  /** Config id (start region id, resource region id, bot id, quest id, ...) */
  id: number | null;
  name: string;
  /** Extra information for the tooltip, e.g. "min level 14" */
  info: string;
  polygons: Point[][];
  circles: RegionCircle[];
  /** Start regions only: the level number from which a player gets this start region */
  minimalLevel?: number | null;
  /** The config's own place object, written back when the polygon is edited */
  place: PlaceConfig;
  /** A polygon of a start, resource or box region: these can be edited and saved on the map */
  editable: boolean;
}

/** Layers whose polygons the map can edit and save (each has its own update endpoint) */
export const EDITABLE_LAYERS: RegionLayer[] = ['start', 'resource', 'box'];

/**
 * All regions of the config. levelNumbers maps a level id to its level number (start regions and quest
 * groups refer to levels by id).
 */
export function collectRegionFeatures(config: ServerGameEngineConfig, levelNumbers: Map<number, number>): RegionFeature[] {
  const features: RegionFeature[] = [];
  const levelText = (levelId: number | null) => levelId == null
    ? 'no level'
    : `L${levelNumbers.get(levelId) ?? '?'} (level id ${levelId})`;

  for (const s of config.startRegionConfigs ?? []) {
    const minimalLevel = s.minimalLevelId != null ? (levelNumbers.get(s.minimalLevelId) ?? null) : null;
    pushFeature(features, 'start', s.id, s.internalName, `from ${levelText(s.minimalLevelId)}`, s.region, minimalLevel);
  }
  for (const r of config.resourceRegionConfigs ?? []) {
    pushFeature(features, 'resource', r.id, r.internalName, `count ${r.count}, resource type ${r.resourceItemTypeId}`, r.region);
  }
  for (const b of config.boxRegionConfigs ?? []) {
    pushFeature(features, 'box', b.id, b.internalName, `count ${b.count}, box type ${b.boxItemTypeId}`, b.region);
  }
  for (const bot of config.botConfigs ?? []) {
    if (bot.type === BotType.REGION) {
      // The realm of a region bot is relative to its camp centre: only the camp region is a place on the map.
      pushFeature(features, 'bot', bot.id, bot.internalName, `region bot, ${bot.campCount ?? '?'} camps`, bot.campRegion);
    } else {
      pushFeature(features, 'bot', bot.id, bot.internalName, bot.npc ? 'npc realm' : 'realm', bot.realm);
    }
  }
  for (const group of config.serverLevelQuestConfigs ?? []) {
    for (const quest of group.questConfigs ?? []) {
      const comparison = quest.conditionConfig?.comparisonConfig;
      const name = quest.internalName || `quest ${quest.id}`;
      const info = `${quest.conditionConfig?.conditionTrigger ?? ''}, ${levelText(group.minimalLevelId)}`;
      if (comparison?.placeConfig) {
        pushFeature(features, 'quest', quest.id, name, info, comparison.placeConfig);
      } else if (comparison?.startRegionId != null) {
        const startRegion = (config.startRegionConfigs ?? []).find(s => s.id === comparison.startRegionId);
        pushFeature(features, 'quest', quest.id, name, `${info}, in start region ${comparison.startRegionId}`, startRegion?.region ?? null);
      }
    }
  }
  return features;
}

function pushFeature(features: RegionFeature[], layer: RegionLayer, id: number | null, name: string, info: string,
                     place: PlaceConfig | null | undefined, minimalLevel?: number | null) {
  if (!place) {
    return;
  }
  const polygons: Point[][] = [];
  const circles: RegionCircle[] = [];
  const corners = place.polygon2D?.corners;
  if (corners && corners.length > 2) {
    polygons.push(corners.map(c => ({x: c.x, y: c.y})));
  } else if (place.position) {
    circles.push({center: {x: place.position.x, y: place.position.y}, radius: place.radius ?? 0});
  }
  if (polygons.length === 0 && circles.length === 0) {
    return;
  }
  const feature: RegionFeature = {
    layer, id, name: name || '', info, polygons, circles, place,
    editable: polygons.length > 0 && EDITABLE_LAYERS.includes(layer)
  };
  if (layer === 'start') {
    feature.minimalLevel = minimalLevel ?? null;
  }
  features.push(feature);
}

/**
 * Even-odd rule, as the game's Polygon2D: a zero-width cut into a hole (as the start region round the
 * Phase 2 lake has) leaves the hole outside.
 */
export function isInsidePolygon(polygon: Point[], point: Point): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y)
      && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function featureContains(feature: RegionFeature, point: Point): boolean {
  return feature.polygons.some(p => isInsidePolygon(p, point))
    || feature.circles.some(c => Math.hypot(point.x - c.center.x, point.y - c.center.y) <= c.radius);
}

/**
 * The start region a player of the given level number gets: the one with the highest minimal level that is
 * not above the player's level (ServerGameEngineConfigEntity.findSlavePlanetConfig4Level).
 */
export function startRegionForLevel(features: RegionFeature[], levelNumber: number): RegionFeature | null {
  let best: RegionFeature | null = null;
  for (const f of features) {
    if (f.layer !== 'start' || f.minimalLevel == null || f.minimalLevel > levelNumber) {
      continue;
    }
    if (!best || f.minimalLevel > best.minimalLevel!) {
      best = f;
    }
  }
  return best;
}

export function featureBounds(features: RegionFeature[]): { x1: number, y1: number, x2: number, y2: number } | null {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const acc = (x: number, y: number) => {
    x1 = Math.min(x1, x);
    y1 = Math.min(y1, y);
    x2 = Math.max(x2, x);
    y2 = Math.max(y2, y);
  };
  for (const f of features) {
    f.polygons.forEach(p => p.forEach(c => acc(c.x, c.y)));
    f.circles.forEach(c => {
      acc(c.center.x - c.radius, c.center.y - c.radius);
      acc(c.center.x + c.radius, c.center.y + c.radius);
    });
  }
  return x1 === Infinity ? null : {x1, y1, x2, y2};
}

/** Index of the corner nearest to the point, if it is not further away than maxDistance */
export function nearestCorner(polygon: Point[], point: Point, maxDistance: number): number | null {
  let best: number | null = null;
  let bestDistance = maxDistance;
  polygon.forEach((corner, i) => {
    const d = Math.hypot(corner.x - point.x, corner.y - point.y);
    if (d <= bestDistance) {
      best = i;
      bestDistance = d;
    }
  });
  return best;
}

/**
 * Inserts the point as a new corner into the edge nearest to it, if that edge is not further away than
 * maxDistance. Returns the index of the new corner or null.
 */
export function insertCornerOnNearestEdge(polygon: Point[], point: Point, maxDistance: number): number | null {
  let bestEdge: number | null = null;
  let bestDistance = maxDistance;
  for (let i = 0; i < polygon.length; i++) {
    const d = distanceToSegment(point, polygon[i], polygon[(i + 1) % polygon.length]);
    if (d <= bestDistance) {
      bestEdge = i;
      bestDistance = d;
    }
  }
  if (bestEdge === null) {
    return null;
  }
  polygon.splice(bestEdge + 1, 0, {x: point.x, y: point.y});
  return bestEdge + 1;
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Number of edge pairs that cross. Edges that only touch (a shared corner, or the zero-width cut into a hole,
 * which runs along the same line twice) do not count.
 */
export function selfIntersections(polygon: Point[]): number {
  const n = polygon.length;
  let count = 0;
  const orient = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  for (let i = 0; i < n; i++) {
    const a = polygon[i], b = polygon[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) {
        continue;
      }
      const c = polygon[j], d = polygon[(j + 1) % n];
      if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) {
        count++;
      }
    }
  }
  return count;
}
