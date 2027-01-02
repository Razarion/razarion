import {TerrainObjectConfig, TerrainObjectPosition, Vertex} from '../../generated/razarion-share';

/**
 * The terrain objects of a planet while they are edited: a list that is made anew with every edit and shares the
 * objects that were not touched. New ones have negative ids until they are saved. Pure data.
 */

export interface ObjectChanges {
  created: TerrainObjectPosition[];
  updated: TerrainObjectPosition[];
  deleted: number[];
}

/** See ObstacleTerrainObject.PLANT_MAX_RADIUS: units drive through what is smaller. Building is blocked by both. */
const PLANT_MAX_RADIUS = 1;

export function isPlant(type: TerrainObjectConfig | undefined): boolean {
  return !type || type.radius < PLANT_MAX_RADIUS;
}

export function newTerrainObject(id: number, typeId: number, x: number, y: number, yaw: number, scale: number): TerrainObjectPosition {
  return {
    id, terrainObjectConfigId: typeId, position: {x, y},
    // The yaw is z, as the height is z in game coordinates
    rotation: {x: 0, y: 0, z: yaw}, scale: {x: scale, y: scale, z: scale}, offset: null
  };
}

export function objectChanges(original: TerrainObjectPosition[], draft: TerrainObjectPosition[]): ObjectChanges {
  const changes: ObjectChanges = {created: [], updated: [], deleted: []};
  if (original === draft) {
    return changes;
  }
  const before = new Map(original.map(o => [o.id, o]));
  for (const object of draft) {
    const old = before.get(object.id);
    before.delete(object.id);
    if (!old) {
      changes.created.push(object);
    } else if (!sameObject(old, object)) {
      changes.updated.push(object);
    }
  }
  changes.deleted = [...before.keys()];
  return changes;
}

/** The changed or deleted objects that are not on the server any more as they were read */
export function objectConflicts(fresh: TerrainObjectPosition[], original: TerrainObjectPosition[], changes: ObjectChanges): number[] {
  const now = new Map(fresh.map(o => [o.id, o]));
  const before = new Map(original.map(o => [o.id, o]));
  return [...changes.updated.map(o => o.id), ...changes.deleted]
    .filter(id => !now.has(id) || !sameObject(now.get(id)!, before.get(id)!));
}

function sameObject(a: TerrainObjectPosition, b: TerrainObjectPosition): boolean {
  return a === b || (a.terrainObjectConfigId === b.terrainObjectConfigId && a.position.x === b.position.x && a.position.y === b.position.y
    && sameVertex(a.scale, b.scale) && sameVertex(a.rotation, b.rotation));
}

function sameVertex(a: Vertex | null, b: Vertex | null): boolean {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.z === b.z);
}
