import {newTerrainObject, objectChanges, objectConflicts} from './terrain-object-draft';

describe('terrain-object-draft', () => {
  const a = newTerrainObject(1, 10, 5, 5, 0, 1), b = newTerrainObject(2, 10, 6, 6, 0, 1), c = newTerrainObject(3, 10, 7, 7, 0, 1);

  it('finds what is new, changed and deleted', () => {
    const moved = {...b, position: {x: 9, y: 9}};
    const added = newTerrainObject(-1, 11, 1, 1, 0, 1);
    expect(objectChanges([a, b, c], [{...a}, moved, added])).toEqual({created: [added], updated: [moved], deleted: [3]});
  });

  it('is a conflict only where the same object was edited by somebody else', () => {
    const changes = objectChanges([a, b, c], [{...a, scale: {x: 2, y: 2, z: 2}}, b]);
    expect(objectConflicts([a, {...b, position: {x: 0, y: 0}}, c], [a, b, c], changes)).toEqual([]);
    expect(objectConflicts([{...a, rotation: {x: 0, y: 0, z: 1}}, b], [a, b, c], changes)).toEqual([1, 3]);
  });
});
