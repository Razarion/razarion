import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playersBox } from '../lib/view-box.mjs';

const planet = { width: 5120, height: 5120 };
const track = (...items) => ({ bases: { 1: { human: true }, 2: { human: false } }, items: items.map(([base, ...p]) => ({ base, p })) });

test('the box holds the players with a margin and stays on the planet', () => {
  assert.deepEqual(playersBox(track([1, [0, 100, 50, null, 0], [1, 2100, 2000, null, 0]]), planet), [0, 0, 2300, 2250]);
});

test('bots and passengers do not widen it, and it is never smaller than the minimum', () => {
  assert.deepEqual(playersBox(track([1, [0, 3000, 3000, null, 0], [1, 0, 0, null, 1]], [2, [0, 5000, 5000, null, 0]]), planet), [2360, 2360, 3640, 3640]);
});

test('players far apart from south to north get a box as wide as high', () => {
  assert.deepEqual(playersBox(track([1, [0, 100, 100, null, 0], [1, 100, 5000, null, 0]]), planet), [0, 0, 5120, 5120]);
});

test('no player, no box', () => {
  assert.equal(playersBox(track([2, [0, 5, 5, null, 0]]), planet), null);
});
