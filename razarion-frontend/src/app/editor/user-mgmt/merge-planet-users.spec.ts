import {mergePlanetUsers} from './merge-planet-users';

describe('mergePlanetUsers', () => {
  const genesis = {planetId: 120, name: 'Genesis', path: '', minimalLevel: 1};
  const nemesis = {planetId: 117, name: 'Nemesis', path: '/planet2', minimalLevel: 12};
  const user = (userId: string, planetId: number, live: any = {}) => ({userId, planetId, baseId: null, ...live}) as any;

  it('takes base and connection from the server that has them and keeps the order', () => {
    const rows = mergePlanetUsers([
      {server: genesis, result: [user('a', 117), user('b', 120, {baseId: 3, systemConnectionOpen: true})]},
      {server: nemesis, result: [user('a', 117, {baseId: 7, gameConnectionOpen: true}), user('b', 120)]}
    ]);

    expect(rows.map(row => [row.userId, row.baseId, row.basePlanet?.name, row.onlinePlanet?.name])).toEqual([
      ['a', 7, 'Nemesis', 'Nemesis'],
      ['b', 3, 'Genesis', 'Genesis']]);
  });

  it('prefers the planet of the level for a player with a base on both', () => {
    for (const order of [[genesis, nemesis], [nemesis, genesis]]) {
      const rows = mergePlanetUsers(order.map(server =>
        ({server, result: [user('a', 117, {baseId: server === nemesis ? 7 : 3})]})));
      expect(rows.length).toBe(1);
      expect(rows[0].baseId).toBe(7);
      expect(rows[0].basePlanet?.name).toBe('Nemesis');
    }
  });

  it('lives with a server that does not answer', () => {
    const rows = mergePlanetUsers([{server: genesis, result: null}, {server: nemesis, result: [user('a', 117)]}]);
    expect(rows.length).toBe(1);
    expect(rows[0].basePlanet).toBeUndefined();
  });
});
