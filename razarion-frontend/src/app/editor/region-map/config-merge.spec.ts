import {ServerLevelQuestConfig} from '../../generated/razarion-share';
import {mergeEntries, mergeQuestGroups, sameValue} from './config-merge';

describe('config-merge', () => {
  const list = () => [
    {id: 1, name: 'a', count: 7, place: {x: 1}},
    {id: 2, name: 'b', count: 8, place: {x: 2}},
    {id: 3, name: 'c', count: 9, place: null}
  ] as { id: number, name: string, count: number, place: { x: number } | null }[];

  it('writes only the edited field and keeps what others changed', () => {
    const fresh = list();
    fresh[0].name = 'other';
    fresh[1].count = 80;
    const edited = list();
    edited[1].place = {x: 20};
    const result = mergeEntries(fresh, list(), edited);
    expect(result.conflicts).toEqual([]);
    expect(result.entries.map(e => [e.id, e.name, e.count, e.place?.x])).toEqual([[1, 'other', 7, 1], [2, 'b', 80, 20], [3, 'c', 9, undefined]]);
  });

  it('adds and deletes, and keeps what others added', () => {
    const fresh = [...list(), {id: 4, name: 'd', count: 1, place: null}];
    const edited = [...list().slice(1), {id: -1, name: 'new', count: 1, place: null}];
    expect(mergeEntries(fresh, list(), edited).entries.map(e => e.id)).toEqual([2, 3, 4, -1]);
  });

  it('reports the same field changed by both, and a changed entry that is gone or was deleted here', () => {
    const edited = list();
    edited[0].count = 70;
    const fresh = list();
    fresh[0].count = 71;
    expect(mergeEntries(fresh, list(), edited).conflicts.map(c => c.id)).toEqual([1]);
    expect(mergeEntries(list().slice(1), list(), edited).conflicts.map(c => c.id)).toEqual([1]);
    expect(mergeEntries(fresh, list(), list().slice(1)).conflicts.map(c => c.id)).toEqual([1]);
    // Both did the same
    fresh[0].count = 70;
    expect(mergeEntries(fresh, list(), edited).conflicts).toEqual([]);
  });

  it('takes null, missing and empty for the same', () => {
    expect(sameValue({a: null, b: []}, {b: undefined})).toBeTrue();
    expect(sameValue({a: 0}, {a: null})).toBeFalse();
    expect(sameValue([1, 2], [2, 1])).toBeFalse();
  });

  const quest = (id: number, xp = 5) => ({id, xp});
  const groups = (...of: [number, { id: number, xp: number }[]][]) =>
    of.map(([id, questConfigs]) => ({id, internalName: '', minimalLevelId: id, questConfigs})) as unknown as ServerLevelQuestConfig[];
  const shape = (g: ServerLevelQuestConfig[]) => g.map(x => [x.id, x.questConfigs.map(q => [q.id, q.xp])]);

  it('merges quests: order, new, deleted, and a quest others changed', () => {
    const original = groups([1, [quest(10), quest(11), quest(12)]], [2, [quest(20)]]);
    const edited = groups([1, [quest(12), quest(-1), quest(10, 50)]], [2, [quest(20)]]);
    const fresh = groups([1, [quest(10), quest(11), quest(12, 99)]], [2, [quest(20, 7), quest(21)]]);
    const result = mergeQuestGroups(fresh, original, edited);
    expect(result.conflicts.length + result.quests.length).toBe(0);
    expect(shape(result.entries)).toEqual([[1, [[12, 99], [-1, 5], [10, 50]]], [2, [[20, 7], [21, 5]]]]);
  });

  it('keeps the order others made if only a quest was edited, refuses if both changed the order', () => {
    const original = groups([1, [quest(10), quest(11)]]);
    const fresh = groups([1, [quest(11), quest(10)]]);
    expect(shape(mergeQuestGroups(fresh, original, groups([1, [quest(10, 50), quest(11)]])).entries)).toEqual([[1, [[11, 5], [10, 50]]]]);
    expect(mergeQuestGroups(fresh, original, groups([1, [quest(10), quest(11), quest(-1)]])).conflicts.length).toBe(1);
  });

  it('adds and deletes levels, and reports edited quests of a level that is gone', () => {
    const original = groups([1, [quest(10)]], [2, []]);
    expect(shape(mergeQuestGroups(original, original, groups([1, [quest(10)]], [-3, [quest(-1)]])).entries)).toEqual([[1, [[10, 5]]], [-3, [[-1, 5]]]]);
    expect(mergeQuestGroups(groups([2, []]), original, groups([1, [quest(10, 50)]], [2, []])).conflicts.length).toBeGreaterThan(0);
    expect(mergeQuestGroups(groups([1, [quest(10)]], [2, [quest(20)]]), original, groups([1, [quest(10)]])).conflicts.length).toBe(1);
  });
});
