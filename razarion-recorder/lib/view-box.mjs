/**
 * The part of the planet where the players were in a track, as [x0, y0, x1, y1] in metres: on Nemesis
 * they fill a corner of the map, and every day a bit more of it. At least as wide as high, so the map
 * keeps its place beside the panel of the video. Null without a player.
 */
export function playersBox(track, planet, { margin = 150, minSize = 1280 } = {}) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const item of track.items) {
    if (!track.bases[item.base]?.human) continue;
    for (const [, x, y, , hidden] of item.p) {
      if (hidden) continue; // inside a transporter: no position of its own
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  if (x0 === Infinity) return null;
  const height = Math.max(minSize, y1 - y0 + 2 * margin);
  const width = Math.max(height, x1 - x0 + 2 * margin);
  return [...stretch(x0, x1, width, planet.width), ...stretch(y0, y1, height, planet.height)]
    .map(Math.round).reduce((box, v, i) => { box[[0, 2, 1, 3][i]] = v; return box; }, []);
}

/** A stretch of this length around from..to, moved inside 0..max. */
function stretch(from, to, length, max) {
  if (length >= max) return [0, max];
  const start = Math.min(max - length, Math.max(0, (from + to - length) / 2));
  return [start, start + length];
}
