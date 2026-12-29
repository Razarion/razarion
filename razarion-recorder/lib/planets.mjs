import { readFileSync, writeFileSync } from 'node:fs';

/**
 * Which planet the server ran when, on disk (state/planets.json): the messages do not say what
 * planet they are from, and a tape can hold two. On 2026-12-29 the round island (120) took the place
 * of planet 119 in the middle of a day - other terrain, item ids from 1 again. A track over such a
 * change would mix the units of both, so a replay is cut there and gets the map of its time.
 */
export class PlanetLog {
  constructor(file) {
    this.file = file;
    this.list = readPlanets(file);
  }

  /** The server runs this planet, since `from` at the latest: the first world it sent. */
  note(planet, from) {
    const last = this.list.at(-1);
    if (!planet || !from) return false;
    if (last?.id === planet.id) {
      if (last.name === planet.name || !planet.name) return false;
      last.name = planet.name;
    } else {
      this.list.push({ from, ...planet });
    }
    writeFileSync(this.file, JSON.stringify(this.list, null, 1));
    return true;
  }

  periods(from, to) {
    return planetPeriods(this.list, from, to);
  }
}

export function readPlanets(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return []; // first run
  }
}

/** The stretch cut at the planet changes: [{ from, to, planet }], oldest first. */
export function planetPeriods(list, from, to) {
  const out = [];
  list.forEach((planet, i) => {
    // The first one known counts for the time before it as well
    const start = Math.max(from, i ? planet.from : from);
    const end = Math.min(to, list[i + 1]?.from ?? to);
    if (start < end) out.push({ from: start, to: end, planet });
  });
  return out;
}
