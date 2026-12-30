// Renders a stretch of the tape as an MP4 time-lapse: the 2D player, frame by frame, in a headless
// Chrome, piped into ffmpeg. Frame by frame rather than screen-recorded, so a slow machine makes a
// slow render instead of a jerky video.
//
//   node scripts/render-video.mjs --minutes 1440 --speed 64 --out day.mp4 [--planet nemesis]
//
// The view is the whole planet, --box x0,y0,x1,y1 (metres) for a part of it,
// --box players for the part where the players were (lib/view-box.mjs). Where the server changed
// its planet in the stretch (state/planets.json), the video changes map and units with it. ffmpeg comes from razarion-social's ffmpeg-static (--ffmpeg to point elsewhere).
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { planetPeriods, readPlanets } from '../lib/planets.mjs';
import { settings, STATE_DIR } from '../lib/config.mjs';
import { playersBox } from '../lib/view-box.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
  return acc;
}, []));

const URL_BASE = args.url || `http://127.0.0.1:${settings.port}`;
const MINUTES = Number(args.minutes || 1440);
const SPEED = Number(args.speed || 64);
const FPS = Number(args.fps || 30);
const OUT = path.resolve(args.out || `replay-${MINUTES}min-${SPEED}x.mp4`);
const W = 1920, H = 1080;
const to = Date.now(), from = to - MINUTES * 60000;
const parts = planetPeriods(readPlanets(path.join(STATE_DIR, 'planets.json')), from, to);
if (!parts.length) throw new Error(`${STATE_DIR}/planets.json knows no planet yet`);
let BOX = null;
if (args.box === 'players') {
  const { planet, from: start, to: end } = parts.at(-1);
  const track = await (await fetch(`${URL_BASE}/api/replay?from=${start}&to=${end}`)).json();
  if (track.error) throw new Error(`no track to find the players in: ${track.error}`);
  BOX = playersBox(track, planet);
  console.log(`box of the players: ${BOX ?? 'none, the whole planet'}`);
} else if (args.box) {
  BOX = args.box.split(',').map(Number);
}
// The planet fills the height, the panel takes the rest of the width
const [viewW, viewH] = BOX ? [BOX[2] - BOX[0], BOX[3] - BOX[1]] : [parts.at(-1).planet.width, parts.at(-1).planet.height];
const PANEL = W - Math.min(W - 480, Math.round(H * viewW / viewH));
const FFMPEG = args.ffmpeg || path.join(settings.socialDir, 'pipeline/node_modules/ffmpeg-static/ffmpeg.exe');
if (!existsSync(FFMPEG)) throw new Error(`ffmpeg not found: ${FFMPEG}`);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: 'dark' });
// The maps come from here, one per part; the page's own is not needed
const { server } = await (await fetch(`${URL_BASE}/api/status`)).json();
async function mapOf(planetId) {
  const res = await fetch(`${server}/rest/image/minimap/${planetId}`);
  if (!res.ok) throw new Error(`map of planet ${planetId}: HTTP ${res.status}`);
  return `data:${res.headers.get('content-type')};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
}
await page.route('**/api/minimap*', (route) => route.abort());
await page.goto(`${URL_BASE}/player`);
await page.addStyleTag({ content: `
  header, footer, aside, #status, #tip { display: none !important; }
  body { display: block !important; margin: 0; overflow: hidden; background: #0f1316; }
  #mapWrap { position: fixed !important; left: 0; top: 0; width: ${W - PANEL}px; height: ${H}px; }
  #map { width: 100%; height: 100%; display: block; }
  #vp { position: fixed; left: ${W - PANEL}px; top: 0; width: ${PANEL}px; height: ${H}px; box-sizing: border-box;
        padding: 64px 56px; background: #161615; color: #e9e9e4; font: 30px/1.45 system-ui, sans-serif; border-left: 1px solid #33332f; }
  #vp h1 { font-size: 60px; margin: 0 0 6px; } #vp .sub { color: #9a9a93; margin-bottom: 48px; } #vp .planet { font-size: 44px; margin-bottom: 28px; min-height: 1.45em; }
  #vp .day { font-size: 36px; color: #9a9a93; } #vp .time { font-size: 120px; line-height: 1.2; font-weight: 600; font-variant-numeric: tabular-nums; margin-bottom: 40px; }
  #vp .bar { height: 8px; background: #33332f; border-radius: 4px; margin-bottom: 48px; } #vp .bar i { display: block; height: 100%; background: #8fb5ea; border-radius: 4px; }
  #vp .row { display: flex; align-items: center; gap: 16px; margin: 12px 0; } #vp .sw { width: 24px; height: 24px; border-radius: 50%; border: 1px solid rgba(0,0,0,.6); }
  #vp .foot { position: absolute; bottom: 56px; left: 56px; right: 56px; color: #9a9a93; font-size: 28px; }
` });

// All parts before the first frame: the tape drops its oldest while the video is made.
const loaded = [];
for (const part of parts) {
  loaded.push(await page.evaluate(async ([part, box, map]) => {
    await load(`from=${part.from}&to=${part.to}`);
    setPlaying(false);
    if (track?.to !== part.to) throw new Error(`no track for planet ${part.planet.id}: ${$('status').textContent}`);
    const image = new Image();
    image.src = map;
    await image.decode();
    track.planet = part.planet;
    const [x0, y0, x1, y1] = box ?? [0, 0, part.planet.width, part.planet.height];
    resize();
    (window.__parts ??= []).push({
      track, image, baseColor, name: part.planet.name ?? '',
      view: { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale: Math.min(canvas.width / (x1 - x0), canvas.height / (y1 - y0)) },
    });
    return { from: track.from, to: track.to, items: track.items.length };
  }, [part, BOX, await mapOf(part.planet.id)]));
}
const meta = { from: loaded[0].from, to: loaded.at(-1).to, items: loaded.reduce((n, part) => n + part.items, 0) };

await page.evaluate((speed) => {
  pace = speed; // blasts and landings last in the time of the video
  const panel = document.createElement('div');
  panel.id = 'vp';
  panel.innerHTML = `<h1>Razarion</h1><div class="sub">The live server, ${speed}× faster</div>
    <div class="planet" id="vpPlanet"></div>
    <div class="day" id="vpDay"></div><div class="time" id="vpTime"></div><div class="bar"><i id="vpBar"></i></div>
    <div class="row"><span class="sw" style="background:${BOT_COLOR}"></span>Bots</div>
    <div class="row"><span class="sw" style="background:${HUMAN_COLORS[0]}"></span><span class="sw" style="background:${HUMAN_COLORS[1]}"></span><span class="sw" style="background:${HUMAN_COLORS[2]}"></span>Players</div>
    <div class="row"><span style="display:inline-block;width:18px;height:3px;background:rgb(255,230,120)"></span>Shots</div>
    <div class="row"><canvas id="vpSpawn" width="40" height="40" style="width:40px;height:40px;margin:0 -8px"></canvas>A player lands</div>
    <div class="row"><canvas id="vpBlast" width="40" height="40" style="width:40px;height:40px;margin:0 -8px"></canvas>Explosion</div>
    <div class="foot">Circles move, squares are buildings.<br>Free to play at razarion.com</div>`;
  document.body.appendChild(panel);
  for (const [id, r] of [['vpSpawn', [7, 15]], ['vpBlast', [10]]]) {
    const icon = document.getElementById(id).getContext('2d');
    if (id === 'vpBlast') { icon.fillStyle = '#ffc23d'; icon.beginPath(); icon.arc(20, 20, 6, 0, Math.PI * 2); icon.fill(); }
    icon.strokeStyle = id === 'vpBlast' ? '#ff9a3c' : HUMAN_COLORS[0];
    icon.lineWidth = 2.5;
    for (const radius of r) { icon.beginPath(); icon.arc(20, 20, radius, 0, Math.PI * 2); icon.stroke(); }
  }
  window.__fmtDay = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Zurich' });
  window.__fmtTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Zurich', hour12: false });
}, SPEED);

const step = SPEED * 1000 / FPS;
const frames = Math.floor((meta.to - meta.from) / step) + 1;
console.log(`${meta.items} items, ${Math.round((meta.to - meta.from) / 60000)} min tape -> ${frames} frames, ${(frames / FPS / 60).toFixed(1)} min video -> ${OUT}`);

const ff = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT],
{ stdio: ['pipe', 'inherit', 'inherit'] });
const ffDone = new Promise((resolve, reject) => ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exit ${code}`)))));

const started = Date.now();
for (let i = 0; i < frames; i++) {
  const t = Math.min(meta.to, meta.from + i * step);
  await page.evaluate(([t, from, to]) => {
    // The planet of that time; in the gap of a change the old one stands still
    const part = __parts.findLast((p) => p.track.from <= t) ?? __parts[0];
    ({ track, image, baseColor, view } = part);
    seek(t);
    draw();
    document.getElementById('vpPlanet').textContent = part.name && `Planet ${part.name.replace(/^Planet /, '')}`;
    const d = new Date(t);
    document.getElementById('vpDay').textContent = __fmtDay.format(d);
    document.getElementById('vpTime').textContent = __fmtTime.format(d);
    document.getElementById('vpBar').style.width = `${(100 * (t - from) / (to - from)).toFixed(2)}%`;
  }, [t, meta.from, meta.to]);
  const jpg = await page.screenshot({ type: 'jpeg', quality: 92 });
  if (!ff.stdin.write(jpg)) await new Promise((resolve) => ff.stdin.once('drain', resolve));
  if (i % 500 === 0) {
    const rate = (i + 1) / ((Date.now() - started) / 1000);
    console.log(`frame ${i}/${frames}  ${rate.toFixed(1)} fps  ~${Math.round((frames - i) / rate / 60)} min left`);
  }
}
ff.stdin.end();
await ffDone;
await browser.close();
console.log(`done in ${Math.round((Date.now() - started) / 60000)} min: ${OUT}`);
