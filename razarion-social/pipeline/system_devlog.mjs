#!/usr/bin/env node
// The system devlog: how one hit on the server becomes an explosion in a browser tab.
//
//   node record_bullet_time.mjs --scene "Badger vs Radar" --shot devlog     # the take, first
//   node system_devlog.mjs                                                   # data/showcase/system/system-1-landscape.mp4
//   node record_bullet_time.mjs --scene "Badger vs Radar" --shot devlog --portrait
//   node system_devlog.mjs --portrait                                        # the reel, code panel at the bottom
//
// Four parts, one file:
//   1. opening  - the shot, the explosion frozen mid-air with the camera swinging round it, the
//                 smoke (the end of the take), under the hook line
//   2. debugger - the take's frozen opening with a debugger laid over it: a breakpoint stepping
//                 through the real code, server to browser, until BabylonExplosion.detonate() -
//                 and the take runs on into the shot, cut on the hit
//   3. diagram  - the whole stack, built quickly, then one packet travelling it
//   4. outro    - open source, the repository, where to play; the music credit, music to the end
//
// The code in the panels is read from git at HEAD, found by the text of its line rather than by a
// line number, so a moved line is still found and a changed one fails loudly instead of showing
// code that no longer exists.

import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { parseArgs } from './lib/args.mjs';
import { DATA_DIR, PIPELINE_ROOT } from './lib/paths.mjs';
import { COLORS, FONT } from './lib/card.mjs';
import { outroPng, GITHUB_REPO } from './lib/showcase-code.mjs';
import { MUSIC, musicOffset } from './lib/finish.mjs';
import { FFMPEG, probeVideo } from './lib/video.mjs';
import { info, step, ok, fail } from '../src/util/log.mjs';

const REPO = join(PIPELINE_ROOT, '..', '..');
const DIR = join(DATA_DIR, 'showcase', 'system');
const FPS = 30;
const MONO = "Consolas, 'Courier New', monospace";

// Where things happen in the devlog take (record_bullet_time.mjs, shot "devlog").
const TAKE = {
  openFrom: 25.6,      // the devlog opens here: just before the Badger fires
  codeTo: 26.9,        // the debugger part ends here, on the hit
  frozenUntil: 23,     // the breakpoint: the world stands still
  resumeUntil: 24.2,   // the move from the debugger's framing into the shot
  orbitFrom: 26.9,     // the explosion is frozen and the camera swings round it
  orbitTo: 31.3,
};

// ---------------------------------------------------------------------------------------------
// The path of one explosion through the code.

const LAYERS = {
  server: { label: 'SERVER', sub: 'Java 21 · Spring Boot · game engine (master)', colour: '#f59e0b' },
  network: { label: 'NETWORK', sub: 'WebSocket', colour: '#7cc4e8' },
  worker: { label: 'BROWSER · WEB WORKER', sub: 'same Java engine, compiled to WebAssembly', colour: '#a78bfa' },
  main: { label: 'BROWSER · MAIN THREAD', sub: 'Java → WebAssembly (TeaVM)', colour: '#a78bfa' },
  ts: { label: 'BROWSER · RENDERER', sub: 'TypeScript · Babylon.js', colour: COLORS.accent },
};

const STEPS = [
  {
    layer: 'server', file: 'razarion-share/src/main/java/com/btxtech/shared/gameengine/planet/projectile/ProjectileService.java',
    line: 'target.onAttacked(weaponType.getDamage(), actor);', before: 3, after: 1,
    note: 'The projectile lands. The server works out who it hits.',
  },
  {
    layer: 'server', file: 'razarion-share/src/main/java/com/btxtech/shared/gameengine/planet/model/SyncBaseItem.java',
    line: 'baseItemService.killSyncItem(this, actor);', before: 4, after: 2,
    note: 'Health below zero: the radar is dead.',
  },
  {
    layer: 'server', file: 'razarion-server/src/main/java/com/btxtech/server/gameengine/ServerGameEngineControl.java',
    line: 'clientGameConnectionService.onSyncItemRemoved(syncBaseItem, true);', before: 2, after: 2,
    note: 'Killed, not just removed - true means: explode.',
  },
  {
    layer: 'server', file: 'razarion-server/src/main/java/com/btxtech/server/gameengine/ClientGameConnectionService.java',
    line: 'sendToClients(GameConnectionPacket.SYNC_ITEM_DELETED, syncItemDeletedInfo);', before: 3, after: 1,
    note: 'Out to every browser that has the game open.',
  },
  {
    layer: 'network', wire: ['SYNC_ITEM_DELETED#{"id":…,"explode":true}'],
    note: 'One line of text over a WebSocket. That is all the browser gets.',
  },
  {
    layer: 'worker', file: 'razarion-share/src/main/java/com/btxtech/shared/gameengine/planet/connection/AbstractServerGameConnection.java',
    line: 'gameEngineWorker.onServerSyncItemDeleted((SyncItemDeletedInfo) param);', before: 1, after: 2,
    note: 'In the browser, the same Java game engine reads it - compiled to WebAssembly.',
  },
  {
    layer: 'worker', file: 'razarion-share/src/main/java/com/btxtech/shared/gameengine/planet/BaseItemService.java',
    line: 'gameLogicService.onSyncBaseItemKilledSlave(syncBaseItem);', before: 5, after: 3,
    note: 'razarion-share: one engine. On the server the master, in the browser its copy.',
  },
  {
    layer: 'main', file: 'razarion-ui-service/src/main/java/com/btxtech/uiservice/item/BaseItemUiService.java',
    line: 'babylonBaseItem.onExplode();', before: 4, after: 2,
    note: 'Out of the worker, to the thread that draws.',
  },
  {
    layer: 'main', file: 'razarion-client-teavm/src/main/java/com/btxtech/client/jso/facade/JsBabylonRenderServiceAccess.java',
    line: 'callMethod0(js, "onExplode");', before: 2, after: 1,
    note: 'Java calls TypeScript across the WebAssembly bridge.',
  },
  {
    layer: 'ts', file: 'razarion-frontend/src/app/game/renderer/babylon-base-item.impl.ts',
    line: 'BabylonExplosion.detonate(', before: 0, after: 3,
    note: 'Babylon.js: a fireball, debris and a shockwave. Resume…',
  },
];

const git = (args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** The lines around the step's line at HEAD, with their numbers, the step's own marked. */
function snippet(s) {
  const all = git(['show', `HEAD:${s.file}`]).split('\n').map((l) => l.replace(/\r$/, '').replace(/\t/g, '    '));
  const hits = all.map((l, i) => (l.includes(s.line) ? i : -1)).filter((i) => i >= 0);
  if (hits.length !== 1) throw new Error(`${s.file}: "${s.line}" found ${hits.length} times, expected once.`);
  const at = hits[0];
  const from = Math.max(0, at - s.before);
  const to = Math.min(all.length - 1, at + s.after);
  const lines = all.slice(from, to + 1);
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((text, i) => ({ no: from + i + 1, text: text.slice(indent), hit: from + i === at }));
}

// ---------------------------------------------------------------------------------------------
// Drawing

const KEYWORDS = new Set(['public', 'private', 'protected', 'void', 'if', 'else', 'return', 'new', 'for', 'try', 'catch',
  'const', 'let', 'this', 'true', 'false', 'null', 'boolean', 'double', 'int', 'final', 'static', 'continue', 'throws']);
const TOKEN = /(\/\/.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|\s+|.)/g;
function tokenColour(t) {
  if (t.startsWith('//')) return '#8a837c';
  if (/^["']/.test(t)) return '#e3b778';
  if (KEYWORDS.has(t)) return COLORS.accent;
  if (/^\d/.test(t)) return '#7cc4e8';
  if (/^[A-Z]/.test(t)) return '#c4b5fd';
  return COLORS.text;
}

/** A play arrow, drawn: the system fonts have no glyph for it. */
function triangle(ctx, x, cy, r) {
  ctx.beginPath();
  ctx.moveTo(x - r * 0.6, cy - r);
  ctx.lineTo(x + r * 0.9, cy);
  ctx.lineTo(x - r * 0.6, cy + r);
  ctx.closePath();
  ctx.fill();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCode(ctx, x, y, lines, size, maxWidth) {
  ctx.textBaseline = 'middle';
  ctx.font = `400 ${size}px ${MONO}`;
  const lh = Math.round(size * 1.5);
  lines.forEach((l, i) => {
    const cy = y + i * lh + lh / 2;
    if (l.hit) {
      ctx.fillStyle = 'rgba(16,185,129,0.22)';
      ctx.fillRect(x - size * 4.6, cy - lh / 2, maxWidth + size * 4.6, lh);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(x - size * 4.1, cy, size * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLORS.accent;
      triangle(ctx, x - size * 3.3, cy, size * 0.42);
    }
    if (l.no) {
      ctx.fillStyle = '#5b5650';
      ctx.textAlign = 'right';
      ctx.fillText(String(l.no), x - size * 0.7, cy);
      ctx.textAlign = 'left';
    }
    let text = l.text;
    if (ctx.measureText(text).width > maxWidth) {
      while (text.length > 4 && ctx.measureText(text + '…').width > maxWidth) text = text.slice(0, -1);
      text += '…';
    }
    let cx = x;
    for (const t of text.match(TOKEN) ?? []) {
      ctx.fillStyle = tokenColour(t);
      ctx.fillText(t, cx, cy);
      cx += ctx.measureText(t).width;
    }
  });
  return lines.length * lh;
}

function wrapText(ctx, text, maxWidth) {
  const out = [];
  let line = '';
  for (const w of text.split(' ')) {
    const c = line ? `${line} ${w}` : w;
    if (ctx.measureText(c).width > maxWidth && line) {
      out.push(line);
      line = w;
    } else line = c;
  }
  if (line) out.push(line);
  return out;
}

/** The debugger over the frozen take: path bar on top, the panel on the right, the note below it. */
function debuggerOverlay(W, H, stepIndex, { resume = false } = {}) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const s = STEPS[stepIndex];
  const layer = LAYERS[s.layer];

  // The path, server to renderer, with where the breakpoint is.
  // Portrait: the path bar below the feed's own header, the panel across the lower half, kept above
  // the caption and buttons the reel players lay over the bottom.
  const portrait = H > W;
  const order = ['server', 'network', 'worker', 'main', 'ts'];
  const names = portrait
    ? { server: 'Server', network: 'Network', worker: 'Worker', main: 'Main', ts: 'Babylon' }
    : { server: 'Server', network: 'Network', worker: 'Worker (WASM)', main: 'Main thread', ts: 'Babylon.js' };
  ctx.font = `600 ${portrait ? 24 : 26}px ${FONT}`;
  const gaps = portrait ? 34 : 46;
  const widths = order.map((k) => ctx.measureText(names[k]).width + (portrait ? 30 : 40));
  const total = widths.reduce((a, b) => a + b, 0) + gaps * (order.length - 1);
  let x = (W - total) / 2;
  const y = portrait ? 150 : 40;
  ctx.textBaseline = 'middle';
  order.forEach((k, i) => {
    const active = k === s.layer;
    const passed = order.indexOf(s.layer) > i;
    ctx.fillStyle = active ? LAYERS[k].colour : passed ? 'rgba(41,37,36,0.9)' : 'rgba(12,10,9,0.75)';
    roundRect(ctx, x, y, widths[i], 50, 25);
    ctx.fill();
    ctx.fillStyle = active ? '#0c0a09' : passed ? COLORS.text : COLORS.muted;
    ctx.fillText(names[k], x + (portrait ? 15 : 20), y + 25);
    if (i < order.length - 1) {
      ctx.fillStyle = passed || active ? COLORS.text : COLORS.muted;
      ctx.fillText('→', x + widths[i] + (portrait ? 4 : 10), y + 25);
    }
    x += widths[i] + gaps;
  });

  // The panel.
  const px = portrait ? 30 : Math.round(W * 0.44), pw = portrait ? W - 60 : W - px - 50, pad = portrait ? 26 : 30;
  const lines = s.wire ? s.wire.map((t) => ({ no: null, text: t, hit: true })) : snippet(s);
  // As large as lets the longest line fit (monospace glyphs are ~0.55 of the size wide), at least 18.
  const room = pw - pad * 2 - (s.wire ? 24 * 3.6 : 24 * 5.2);
  const size = Math.max(18, Math.min(24, Math.floor(room / (Math.max(...lines.map((l) => l.text.length)) * 0.55))));
  const lh = Math.round(size * 1.5);
  const head = 96;
  ctx.font = `500 ${portrait ? 30 : 25}px ${FONT}`;
  const noteLh = portrait ? 42 : 36;
  const noteLines = wrapText(ctx, s.note, pw - pad * 2);
  const ph = head + pad + lines.length * lh + pad + noteLines.length * noteLh + pad;
  // Portrait: the panel's bottom at about 0.77 of the height, clear of the feed's caption.
  const py = portrait ? Math.round(H * 0.77 - ph) : Math.round(Math.max(130, (H - ph) / 2));

  // Paused badge, as a debugger shows it: bottom left, in portrait just above the panel.
  ctx.font = `700 26px ${FONT}`;
  const badge = resume ? 'RESUMED' : 'PAUSED AT BREAKPOINT';
  const bw = ctx.measureText(badge).width + 86;
  const bx = portrait ? px : 60, by = portrait ? py - 70 : H - 110;
  ctx.fillStyle = resume ? COLORS.accent : '#ef4444';
  roundRect(ctx, bx, by, bw, 52, 10);
  ctx.fill();
  ctx.fillStyle = '#0c0a09';
  if (resume) triangle(ctx, bx + 32, by + 26, 12);
  else {
    ctx.fillRect(bx + 22, by + 14, 7, 24);
    ctx.fillRect(bx + 35, by + 14, 7, 24);
  }
  ctx.fillText(badge, bx + 64, by + 26);
  ctx.fillStyle = 'rgba(12,10,9,0.86)';
  roundRect(ctx, px, py, pw, ph, 18);
  ctx.fill();
  ctx.fillStyle = layer.colour;
  ctx.fillRect(px, py + 18, 6, ph - 36);

  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = layer.colour;
  ctx.fillText(layer.label, px + pad, py + 34);
  ctx.font = `400 22px ${FONT}`;
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(layer.sub, px + pad + ctx.measureText(layer.label).width + 24, py + 34);
  ctx.font = `600 24px ${MONO}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(s.file ? basename(s.file) : 'WebSocket frame', px + pad, py + 70);
  ctx.fillStyle = COLORS.rule;
  ctx.fillRect(px + pad, py + head - 4, pw - pad * 2, 2);

  const codeX = px + pad + (s.wire ? size * 3.6 : size * 5.2);
  drawCode(ctx, codeX, py + head + pad, lines, size, pw - (codeX - px) - pad);

  ctx.font = `500 ${portrait ? 30 : 25}px ${FONT}`;
  ctx.fillStyle = COLORS.text;
  noteLines.forEach((l, i) => ctx.fillText(l, px + pad, py + head + pad + lines.length * lh + pad + noteLh / 2 + i * noteLh));

  // Step counter.
  ctx.font = `600 22px ${FONT}`;
  ctx.fillStyle = COLORS.muted;
  const counter = `step ${stepIndex + 1} / ${STEPS.length}`;
  ctx.fillText(counter, px + pw - pad - ctx.measureText(counter).width, py + 34);
  return canvas.toBuffer('image/png');
}

/** A band of text, as lib/finish.mjs draws its hook. */
function bandPng(W, H, text, at, size = 64) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.font = `700 ${size}px ${FONT}`;
  const lines = wrapText(ctx, text, W * 0.8);
  const lh = size * 1.2, pad = size * 0.45;
  const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2.4;
  const bh = lines.length * lh + pad * 2;
  const top = H * at - bh / 2;
  ctx.fillStyle = 'rgba(12,10,9,0.72)';
  roundRect(ctx, (W - bw) / 2, top, bw, bh, size * 0.3);
  ctx.fill();
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect((W - bw) / 2, top, 7, bh);
  ctx.fillStyle = COLORS.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, W / 2, top + pad + lh * (i + 0.5)));
  return canvas.toBuffer('image/png');
}

// ---------------------------------------------------------------------------------------------
// The diagram, animated

const STACK = [
  { group: 'browser', name: 'GUI', tech: 'Angular · PrimeNG', what: 'menus, chat, quests', colour: COLORS.accent },
  { group: 'browser', name: 'Renderer', tech: 'Babylon.js · WebGL', what: 'terrain, units, explosions', colour: COLORS.accent },
  { group: 'browser', name: 'Game engine', tech: 'Java → WebAssembly (TeaVM) · Web Worker', what: 'its own copy of the world', colour: '#a78bfa' },
  { group: 'net', name: 'Network', tech: 'WebSocket', what: 'commands up, changes down', colour: '#7cc4e8' },
  { group: 'server', name: 'Game server', tech: 'Java 21 · Spring Boot', what: 'the same engine - the master', colour: '#f59e0b' },
  { group: 'server', name: 'Kubernetes', tech: 'Google Kubernetes Engine', what: 'runs it all in containers', colour: '#f59e0b' },
  { group: 'server', name: 'Databases', tech: 'MariaDB · MongoDB', what: 'the planet · the history', colour: '#f59e0b' },
];

// After the code the viewer has seen the path once; the stack only has to sum it up, so it is
// built quickly (0.6 s a layer, was 1.9) and the packet goes up it right after.
const DIAGRAM = {
  layerEvery: 0.6,      // a new layer this often
  shareAt: 5.4,         // the bracket: one engine, two places
  packetAt: 7.0,        // a packet goes up the stack
  seconds: 12.5,
};

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const easeOut = (x) => 1 - (1 - clamp01(x)) ** 3;

function drawDiagram(ctx, W, H, t) {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, COLORS.background);
  bg.addColorStop(1, COLORS.backgroundDeep);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.textBaseline = 'middle';
  ctx.font = `700 46px ${FONT}`;
  ctx.fillStyle = COLORS.text;
  const title = 'What runs when you play Razarion';
  // Portrait: below the feed's header, above its caption; the technology on a line of its own.
  const portrait = H > W;
  ctx.globalAlpha = easeOut(t / 0.3);
  ctx.fillText(title, (W - ctx.measureText(title).width) / 2, portrait ? 250 : 70);
  ctx.globalAlpha = 1;

  const left = portrait ? 120 : 360, right = portrait ? W - 110 : W - 360, top = portrait ? 320 : 140, gap = 14;
  const h = (H - top - (portrait ? 400 : 60) - gap * (STACK.length - 1)) / STACK.length;
  const rows = STACK.map((l, i) => ({ ...l, y: top + i * (h + gap) }));

  rows.forEach((l, i) => {
    const appear = easeOut((t - 0.4 - i * DIAGRAM.layerEvery) / 0.35);
    if (appear <= 0) return;
    ctx.globalAlpha = appear;
    const dx = (1 - appear) * -60;
    ctx.fillStyle = 'rgba(41,37,36,0.95)';
    roundRect(ctx, left + dx, l.y, right - left, h, 14);
    ctx.fill();
    ctx.fillStyle = l.colour;
    ctx.fillRect(left + dx, l.y + 10, 8, h - 20);
    const lift = portrait ? 20 : 0;
    ctx.font = `700 34px ${FONT}`;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(l.name, left + dx + 40, l.y + h / 2 - 16 - lift);
    ctx.font = `400 24px ${FONT}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(l.what, left + dx + 40, l.y + h / 2 + 22 - lift);
    ctx.font = `600 ${portrait ? 24 : 27}px ${MONO}`;
    ctx.fillStyle = l.colour;
    if (portrait) ctx.fillText(l.tech, left + dx + 40, l.y + h / 2 + 56 - lift);
    else ctx.fillText(l.tech, right + dx - 40 - ctx.measureText(l.tech).width, l.y + h / 2);
    ctx.globalAlpha = 1;
  });

  // The two halves: a browser tab and a data centre.
  const brace = (from, to, label, side, at) => {
    const a = easeOut((t - at) / 0.6);
    if (a <= 0) return;
    ctx.globalAlpha = a;
    const y0 = rows[from].y, y1 = rows[to].y + h;
    const x = side === 'left' ? left - 30 : right + 30;
    const d = side === 'left' ? -1 : 1;
    ctx.strokeStyle = COLORS.muted;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x + d * 18, y0);
    ctx.lineTo(x + d * 18, y1);
    ctx.lineTo(x, y1);
    ctx.stroke();
    ctx.save();
    ctx.translate(x + d * 50, (y0 + y1) / 2);
    ctx.rotate(d * Math.PI / 2 * -1);
    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = COLORS.muted;
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, 0);
    ctx.restore();
    ctx.globalAlpha = 1;
  };
  brace(0, 2, 'IN YOUR BROWSER TAB', 'left', 0.4 + 3 * DIAGRAM.layerEvery);
  brace(4, 6, 'IN THE CLOUD', 'left', 0.4 + 7 * DIAGRAM.layerEvery);

  // One engine, two places.
  const share = easeOut((t - DIAGRAM.shareAt) / 0.6);
  if (share > 0) {
    ctx.globalAlpha = share;
    const a = rows[2], b = rows[4];
    const x = portrait ? right + 8 : right + 40;
    ctx.strokeStyle = '#c4b5fd';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(right - 6, a.y + h / 2);
    ctx.lineTo(x + 20, a.y + h / 2);
    ctx.lineTo(x + 20, b.y + h / 2);
    ctx.lineTo(right - 6, b.y + h / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `700 26px ${FONT}`;
    ctx.fillStyle = '#c4b5fd';
    if (portrait) {
      // No room beside the stack: the label runs up along the bracket.
      ctx.save();
      ctx.translate(x + 50, (a.y + b.y + h) / 2);
      ctx.rotate(Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText('razarion-share: one engine, two places', 0, 0);
      ctx.restore();
    } else {
      const lines = ['razarion-share:', 'one Java engine,', 'two places'];
      lines.forEach((l, i) => ctx.fillText(l, x + 40, (a.y + b.y + h) / 2 - 36 + i * 34));
    }
    ctx.globalAlpha = 1;
  }

  // A packet from the server up to the renderer.
  const p = (t - DIAGRAM.packetAt) / 3.0;
  if (p > 0 && p < 1.15) {
    const from = rows[4].y + h / 2, to = rows[1].y + h / 2;
    const y = from + (to - from) * easeOut(Math.min(1, p));
    const x = (left + right) / 2 - 60;
    ctx.globalAlpha = p > 1 ? 1 - (p - 1) / 0.15 : 1;
    ctx.font = `600 24px ${MONO}`;
    const label = 'SYNC_ITEM_DELETED#{"explode":true}';
    const w = ctx.measureText(label).width + 36;
    ctx.shadowColor = '#7cc4e8';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#0c4a6e';
    roundRect(ctx, x - w / 2, y - 24, w, 48, 24);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText(label, x - w / 2 + 18, y);
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------------------------------------
// ffmpeg

function run(args) {
  execFileSync(FFMPEG, ['-y', '-v', 'error', ...args], { stdio: ['ignore', 'inherit', 'inherit'], maxBuffer: 64 * 1024 * 1024 });
}

const ENCODE = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', String(FPS)];

async function renderFrames(out, W, H, seconds, draw) {
  const ff = spawn(FFMPEG, ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', ...ENCODE, out],
    { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exit ${c}`)))));
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < Math.round(seconds * FPS); i++) {
    ctx.save();
    draw(ctx, W, H, i / FPS);
    ctx.restore();
    if (!ff.stdin.write(canvas.toBuffer('image/jpeg', 92))) await new Promise((r) => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await done;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const shape = args.portrait ? 'portrait' : 'landscape';
  const [W, H] = args.portrait ? [1080, 1920] : [1920, 1080];
  // Where the bands sit: in portrait below the feed's header and above its caption.
  const band = args.portrait ? { hook: 0.2, freeze: 0.72 } : { hook: 0.16, freeze: 0.86 };
  const take = join(DIR, `devlog-${shape}.mp4`);
  const probe = await probeVideo(take);
  if (!probe) throw new Error(`No take at ${take} - record it first: node record_bullet_time.mjs --shot devlog`);
  const work = join(DIR, 'work');
  mkdirSync(work, { recursive: true });

  // 1. Opening: the shot, the bullet time round the frozen fireball and the smoke - the take from
  // just before the Badger fires to its end, the hook line over its first seconds.
  step('opening');
  const fromTake = (t) => (t - TAKE.openFrom).toFixed(2);
  writeFileSync(join(work, 'hook.png'), bandPng(W, H, 'How one line of code becomes this', band.hook));
  writeFileSync(join(work, 'freeze.png'), bandPng(W, H, 'The game\'s clock stopped. The camera did not.', band.freeze, 44));
  run(['-ss', String(TAKE.openFrom), '-i', take, '-loop', '1', '-i', join(work, 'hook.png'), '-loop', '1', '-i', join(work, 'freeze.png'),
    '-filter_complex', `[0:v][1:v]overlay=0:0:shortest=1:enable='lt(t,3.0)'[h];`
      + `[h][2:v]overlay=0:0:shortest=1:enable='between(t,${fromTake(TAKE.orbitFrom + 1.4)},${fromTake(TAKE.orbitTo - 0.3)})'[v]`,
    '-map', '[v]', ...ENCODE, join(work, '1-opening.mp4')]);

  // 3. The diagram (written before 2 for the order of the steps below only).
  step('diagram');
  await renderFrames(join(work, '3-diagram.mp4'), W, H, DIAGRAM.seconds, (ctx, w, h, t) => drawDiagram(ctx, w, h, t));

  // 2. The debugger, over the take's frozen opening; the take then runs on into the shot and is cut
  // as the explosion freezes - the opening has shown the rest.
  step('debugger');
  const stepStart = 0.6;
  const stepLength = (TAKE.frozenUntil - stepStart) / STEPS.length;
  const inputs = ['-i', take];
  const chain = [];
  let last = '0:v';
  STEPS.forEach((_, i) => {
    const png = join(work, `step-${i + 1}.png`);
    writeFileSync(png, debuggerOverlay(W, H, i));
    inputs.push('-i', png);
    const from = stepStart + i * stepLength;
    const to = i === STEPS.length - 1 ? TAKE.frozenUntil : from + stepLength;
    chain.push(`[${last}][${i + 1}:v]overlay=0:0:enable='between(t,${from.toFixed(2)},${to.toFixed(2)})'[s${i}]`);
    last = `s${i}`;
  });
  writeFileSync(join(work, 'resume.png'), debuggerOverlay(W, H, STEPS.length - 1, { resume: true }));
  inputs.push('-i', join(work, 'resume.png'));
  chain.push(`[${last}][${STEPS.length + 1}:v]overlay=0:0:enable='between(t,${TAKE.frozenUntil},${(TAKE.resumeUntil - 0.4).toFixed(2)})'[r]`);
  run([...inputs, '-t', String(TAKE.codeTo), '-filter_complex', chain.join(';'), '-map', '[r]', ...ENCODE, join(work, '2-debugger.mp4')]);

  // 4. Outro, the music playing on under it to the last second.
  step('outro');
  writeFileSync(join(work, 'outro.png'), outroPng(W, H, { music: MUSIC }));
  run(['-loop', '1', '-t', '6', '-i', join(work, 'outro.png'),
    '-vf', 'fade=t=in:d=0.4', ...ENCODE, join(work, '4-outro.mp4')]);

  // Joined, with the music under all of it.
  step('joining, with music');
  const parts = ['1-opening', '2-debugger', '3-diagram', '4-outro'].map((p) => join(work, `${p}.mp4`));
  const lengths = await Promise.all(parts.map(async (p) => (await probeVideo(p)).duration));
  const totalSeconds = lengths.reduce((a, b) => a + b, 0);
  const out = join(DIR, `system-1-${shape}.mp4`);
  run([...parts.flatMap((p) => ['-i', p]), '-ss', String(musicOffset('system-1') % 200), '-i', MUSIC.file,
    '-filter_complex', `${parts.map((_, i) => `[${i}:v]`).join('')}concat=n=${parts.length}:v=1:a=0[v];`
      + `[${parts.length}:a]atrim=0:${totalSeconds.toFixed(2)},asetpts=PTS-STARTPTS,afade=t=in:d=0.5,afade=t=out:st=${(totalSeconds - 1.2).toFixed(2)}:d=1.2,volume=0.85[a]`,
    '-map', '[v]', '-map', '[a]', ...ENCODE, '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
  if (!args.keep) rmSync(work, { recursive: true, force: true });
  const p = await probeVideo(out);
  ok(`${out}: ${p.width}x${p.height}, ${p.duration.toFixed(1)} s (${lengths.map((l) => l.toFixed(1)).join(' + ')})`);
  info(`  Code: ${GITHUB_REPO}`);
}

main().catch((e) => {
  fail(e.message);
  process.exitCode = 1;
});
