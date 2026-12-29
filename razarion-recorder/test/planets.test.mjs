// node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PlanetLog, readPlanets } from '../lib/planets.mjs';

const OLD = { id: 119, width: 1280, height: 1280 };
const NEW = { id: 120, width: 1280, height: 1280 };

test('a planet is written down once, and a stretch is cut where it changed', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'planets-')), 'planets.json');
  const log = new PlanetLog(file);
  assert.deepEqual(log.periods(0, 10), []);
  log.note(OLD, 100);
  log.note(OLD, 200); // a reconnect
  log.note(null, 250); // a server just started
  log.note(NEW, 300);
  assert.deepEqual(readPlanets(file).map((p) => [p.id, p.from]), [[119, 100], [120, 300]]);

  const cut = (from, to) => new PlanetLog(file).periods(from, to).map((p) => [p.planet.id, p.from, p.to]);
  assert.deepEqual(cut(50, 400), [[119, 50, 300], [120, 300, 400]]);
  assert.deepEqual(cut(300, 400), [[120, 300, 400]]);
  assert.deepEqual(cut(110, 300), [[119, 110, 300]]);
});

test('a name that comes later is added, not a new planet', () => {
  const log = new PlanetLog(join(mkdtempSync(join(tmpdir(), 'planets-')), 'planets.json'));
  log.note(NEW, 300);
  log.note({ ...NEW, name: 'Genesis' }, 400);
  assert.deepEqual(log.list, [{ from: 300, ...NEW, name: 'Genesis' }]);
});
