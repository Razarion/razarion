// node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANETS, planetOf } from '../lib/config.mjs';
import { World } from '../lib/world.mjs';
import { Players } from '../lib/players.mjs';

test('--planet names the planet, Genesis without it, anything else is refused', () => {
  assert.equal(planetOf(['node', 'recorder.mjs']).key, 'genesis');
  assert.equal(planetOf(['node', 'recorder.mjs', '--planet', 'nemesis']).path, '/planet2');
  assert.throws(() => planetOf(['node', 'recorder.mjs', '--planet', 'mars']));
  assert.throws(() => planetOf(['node', 'recorder.mjs', '--planet']));
});

test('two recorders share neither port nor state, and one alone answers the chat', () => {
  const { genesis, nemesis } = PLANETS;
  assert.notEqual(genesis.port, nemesis.port);
  assert.notEqual(genesis.state, nemesis.state);
  assert.equal([genesis, nemesis].filter((p) => p.chat).length, 1);
});

test('the funnel begins with the first level of the planet', () => {
  const world = new World();
  world.setConfig({ quests: [{ id: 1, name: 'first', levelNumber: 1, orderInLevel: 0 }, { id: 2, name: 'twelfth', levelNumber: 12, orderInLevel: 0 }] });
  const steps = new Players(world, PLANETS.nemesis).funnel(0).steps.map((s) => s.step);
  assert.deepEqual(steps, ['base created', 'L12 twelfth']);
});
