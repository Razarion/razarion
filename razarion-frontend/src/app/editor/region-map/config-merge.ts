import {ServerLevelQuestConfig} from '../../generated/razarion-share';

/**
 * Writes edited regions, bots and quests into the list just read from the server. The update endpoints replace
 * the whole list, so sending the one read when the page was opened would undo whatever a script or another tab
 * changed since. Pure data, as region-map-model.
 */

export interface Entry {
  id: number | null;
}

export interface MergeResult<T> {
  entries: T[];
  /** The edited entries that were changed or deleted by somebody else: nothing may be saved */
  conflicts: T[];
}

/**
 * Entries are found by their id, a negative id is a new one. Of a changed entry only the fields that were edited
 * are written; a field that somebody else changed as well is a conflict.
 */
export function mergeEntries<T extends Entry>(fresh: T[], original: T[], edited: T[]): MergeResult<T> {
  const conflicts: T[] = [];
  const merged = new Map<number | null, T>(fresh.map(f => [f.id, f]));
  const editedIds = new Set(edited.map(e => e.id));
  for (const before of original) {
    if (!editedIds.has(before.id)) {
      const now = merged.get(before.id);
      if (now && !sameValue(now, before)) {
        conflicts.push(before);
      }
      merged.delete(before.id);
    }
  }
  for (const entry of edited) {
    const before = original.find(o => o.id === entry.id);
    if (before && sameValue(before, entry)) {
      continue;
    }
    const now = merged.get(entry.id);
    if (!before) {
      merged.set(entry.id, entry);
    } else if (!now) {
      conflicts.push(entry);
    } else {
      const fields = mergeFields(now, before, entry);
      fields ? merged.set(entry.id, fields) : conflicts.push(entry);
    }
  }
  return {entries: [...merged.values()], conflicts};
}

/** null: a field that was edited is not what it was */
function mergeFields<T extends object>(now: T, before: T, edited: T): T | null {
  const result = {...now};
  for (const key of Object.keys(edited) as (keyof T)[]) {
    if (!sameValue(before[key], edited[key])) {
      if (!sameValue(now[key], before[key]) && !sameValue(now[key], edited[key])) {
        return null;
      }
      result[key] = edited[key];
    }
  }
  return result;
}

/** As mergeEntries, and the same for the quests in the groups. Which quests a group has, and in which order, is one field. */
export function mergeQuestGroups(fresh: ServerLevelQuestConfig[], original: ServerLevelQuestConfig[],
                                 edited: ServerLevelQuestConfig[]): MergeResult<ServerLevelQuestConfig> & { quests: string[] } {
  const quests: string[] = [];
  const conflicts: ServerLevelQuestConfig[] = [];
  const ids = (group: ServerLevelQuestConfig) => group.questConfigs.map(q => q.id);
  for (const after of edited) {
    const before = original.find(o => o.id === after.id);
    if (before && !fresh.some(f => f.id === after.id) && !sameValue(before, after)) {
      conflicts.push(after);
    }
  }
  const freshMerged = fresh.map(group => {
    const before = original.find(o => o.id === group.id);
    const after = edited.find(e => e.id === group.id);
    if (!before || !after || sameValue(before, after)) {
      return group;
    }
    const sameOrder = sameValue(ids(before), ids(after));
    if (!sameOrder && !sameValue(ids(group), ids(before))) {
      conflicts.push(after);
      return group;
    }
    const merged = mergeEntries(group.questConfigs, before.questConfigs, after.questConfigs);
    quests.push(...merged.conflicts.map(q => `quest ${q.id}`));
    const order = ids(sameOrder ? group : after);
    return {
      ...group,
      questConfigs: order.map(id => merged.entries.find(q => q.id === id)!).filter(q => !!q)
    };
  });
  // The quests are done: what is left are new and deleted groups, and their own fields
  const withoutQuests = (groups: ServerLevelQuestConfig[]) => groups.map(g => ({...g, questConfigs: []}));
  const kept = original.filter(o => edited.some(e => e.id === o.id));
  const fields = mergeEntries(withoutQuests(freshMerged), withoutQuests(kept), withoutQuests(edited));
  const entries = fields.entries
    .map(group => ({
      ...group,
      questConfigs: (freshMerged.find(f => f.id === group.id) ?? edited.find(e => e.id === group.id)!).questConfigs
    }))
    .filter(group => {
      const deleted = original.find(o => o.id === group.id && !kept.includes(o));
      if (deleted && !sameValue(deleted, group)) {
        conflicts.push(deleted);
      }
      return !deleted;
    });
  return {entries, conflicts: [...conflicts, ...fields.conflicts], quests};
}

/** By value; a missing field, null and an empty list or map are the same, as the server makes one of the other */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b || (isEmpty(a) && isEmpty(b))) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) {
    return false;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every(key => sameValue((a as any)[key], (b as any)[key]));
}

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'object' && Object.keys(value).length === 0);
}
