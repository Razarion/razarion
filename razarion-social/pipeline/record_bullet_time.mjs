#!/usr/bin/env node
// Films a studio scene frame by frame on a clock of its own, so time can slow down and stand still
// while the camera keeps moving - the "bullet time" shot of the system devlog (an explosion frozen
// mid-fireball, the camera swinging round it).
//
//   node record_bullet_time.mjs --scene "Badger vs Radar" --shot matrix
//   node record_bullet_time.mjs --scene "Badger vs Radar" --shot matrix --portrait --head
//   node record_bullet_time.mjs --list
//
// The studio's own recorder (MediaRecorder on the canvas) records in real time, and everything that
// moves in the game - particles, the shockwave, the debris, the studio's fire-then-explode - runs
// on performance.now(), Date.now(), setTimeout and the engine's frame time. So before the scene is
// staged the page's clock is replaced: from then on time advances only when this script says, by
// 1/30 s for each frame at normal speed, by less in slow motion and by nothing at all in a freeze.
// Each frame is rendered, read off the canvas and handed to ffmpeg. The take therefore plays
// smoothly at 30 fps however slow the GPU is, and the same shot comes out the same every time.
//
// Needs the studio dev server (npm run studio:start, :4300) in front of this checkout's backend
// (:8081), and window.razStudio in the scene composer (scene-composer-task.component.ts).

import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from './lib/args.mjs';
import { PIPELINE_ROOT } from './lib/paths.mjs';
import { withStudioPage, renderingCapabilities, isSoftwareRenderer, assertPageUsable } from './lib/browser.mjs';
import { FFMPEG, probeVideo } from './lib/video.mjs';
import { info, step, ok, fail } from '../src/util/log.mjs';

const DEFAULT_URL = 'http://localhost:4300/scenes';
const DEFAULT_API = 'http://127.0.0.1:8081';
const FPS = 30;

/**
 * A shot is a list of segments played one after another. Per segment: its length on screen, the
 * speed of time (`scale`, from -> to across the segment; 1 real time, 0 frozen), the camera
 * (alpha/beta/radius, from -> to, eased; around the target item unless `target` is given), and
 * actions fired at its start. `alpha` is relative to the camera the scene was saved with.
 */
// Fire, slow down into a freeze, swing round the frozen explosion at eye level, run on.
const MATRIX = [
      { seconds: 1.6, scale: [1, 1], cam: { alpha: [-0.5, -0.35], beta: [1.05, 1.15], radius: [30, 24] } },
      { seconds: 0.4, scale: [1, 1], cam: { alpha: [-0.35, -0.32], beta: [1.15, 1.17], radius: [24, 23] }, actions: ['fire'] },
      // Time runs down into the freeze as the fireball opens and the debris leaves.
      { seconds: 0.6, scale: [0.6, 0.03], cam: { alpha: [-0.32, -0.25], beta: [1.17, 1.22], radius: [23, 22] } },
      // Frozen: the swing round it, at eye level.
      { seconds: 4.5, scale: [0, 0], cam: { alpha: [-0.25, Math.PI * 0.85], beta: [1.22, 1.32], radius: [22, 20] } },
      // And on again, slow, then at speed.
      { seconds: 1.2, scale: [0.03, 0.4], cam: { alpha: [Math.PI * 0.85, Math.PI * 0.92], beta: [1.32, 1.25], radius: [20, 22] } },
      { seconds: 1.8, scale: [0.4, 1], cam: { alpha: [Math.PI * 0.92, Math.PI], beta: [1.25, 1.1], radius: [22, 28] } },
];

const SHOTS = {
  matrix: { target: 'attackTarget', segments: MATRIX },
  // The system devlog: the world stands still at a breakpoint while the code is stepped through
  // (the code panel is laid over the right half afterwards, so the target sits left of centre),
  // then the shot moves into the matrix one without a cut.
  devlog: {
    target: 'attackTarget',
    segments: [
      { seconds: 23, scale: [0, 0], cam: { alpha: [-0.9, -0.55], beta: [0.95, 1.05], radius: [25, 21], offset: [6, 5.5] } },
      { seconds: 1.2, scale: [0, 0], cam: { alpha: [-0.55, -0.5], beta: [1.05, 1.05], radius: [21, 30], offset: [5.5, 0] } },
      ...MATRIX,
    ],
  },
};

// The page's clock, installed before any of its scripts run and idle until enable().
function installClock() {
  const realNow = performance.now.bind(performance);
  const realDateNow = Date.now;
  const real = {
    setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window),
    setInterval: window.setInterval.bind(window), clearInterval: window.clearInterval.bind(window),
    requestAnimationFrame: window.requestAnimationFrame.bind(window), cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  };
  let on = false;
  let t = 0;
  let dateBase = 0;
  let nextId = 1e9;
  const timers = new Map();
  const frames = new Map();

  performance.now = () => (on ? t : realNow());
  Date.now = () => (on ? Math.round(dateBase + t) : realDateNow());
  window.setTimeout = (fn, ms = 0, ...args) => {
    if (!on) return real.setTimeout(fn, ms, ...args);
    const id = nextId++;
    timers.set(id, { at: t + Math.max(0, Number(ms) || 0), fn, args });
    return id;
  };
  window.setInterval = (fn, ms = 0, ...args) => {
    if (!on) return real.setInterval(fn, ms, ...args);
    const id = nextId++;
    const every = Math.max(1, Number(ms) || 0);
    timers.set(id, { at: t + every, fn, args, every });
    return id;
  };
  window.clearTimeout = (id) => { if (!timers.delete(id)) real.clearTimeout(id); };
  window.clearInterval = (id) => { if (!timers.delete(id)) real.clearInterval(id); };
  window.requestAnimationFrame = (fn) => {
    if (!on) return real.requestAnimationFrame(fn);
    const id = nextId++;
    frames.set(id, fn);
    return id;
  };
  window.cancelAnimationFrame = (id) => { if (!frames.delete(id)) real.cancelAnimationFrame(id); };

  window.__clock = {
    enable() {
      t = realNow();
      dateBase = realDateNow() - t;
      on = true;
    },
    /** Advances by `ms` (timers fire in order, at their own time), then draws one frame. */
    step(ms) {
      const end = t + ms;
      for (;;) {
        let due = null;
        for (const [id, timer] of timers) if (timer.at <= end && (!due || timer.at < due[1].at)) due = [id, timer];
        if (!due) break;
        const [id, timer] = due;
        t = Math.max(t, timer.at);
        if (timer.every) timer.at += timer.every;
        else timers.delete(id);
        try { timer.fn(...timer.args); } catch (e) { console.error('[clock] timer', e); }
      }
      t = end;
      const callbacks = [...frames.values()];
      frames.clear();
      for (const cb of callbacks) {
        try { cb(t); } catch (e) { console.error('[clock] frame', e); }
      }
    },
  };
}

const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
const lerp = ([a, b], x) => a + (b - a) * x;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.list) {
    for (const [name, s] of Object.entries(SHOTS)) info(`  ${name}  ${s.segments.reduce((n, x) => n + x.seconds, 0).toFixed(1)} s`);
    return;
  }
  const sceneName = String(args.scene ?? 'Badger vs Radar');
  const shot = SHOTS[String(args.shot ?? 'matrix')];
  if (!shot) throw new Error(`No shot "${args.shot}". Known: ${Object.keys(SHOTS).join(', ')}`);
  const portrait = Boolean(args.portrait);
  const [width, height] = portrait ? [1080, 1920] : [1920, 1080];
  const slug = `${String(args.shot ?? 'matrix')}-${portrait ? 'portrait' : 'landscape'}`;
  const out = resolve(PIPELINE_ROOT, String(args.out ?? join('data', 'showcase', 'system', `${slug}.mp4`)));
  mkdirSync(dirname(out), { recursive: true });

  await withStudioPage({ url: String(args.url ?? DEFAULT_URL), apiBase: String(args.api ?? DEFAULT_API), headless: !args.head }, async (page, { context }) => {
    await page.addInitScript(installClock);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await assertPageUsable(page);
    const caps = await renderingCapabilities(page);
    step(`renderer ${caps.renderer ?? 'none'}`);
    if (isSoftwareRenderer(caps.renderer)) throw new Error(`Software rendering (${caps.renderer}) - fix the GPU first.`);

    const row = page.locator('.scene-list li', { hasText: sceneName }).first();
    await row.waitFor({ state: 'visible', timeout: 30_000 });
    await row.click();
    step('scene opened, waiting for models and ground');
    await page.locator('.loading-overlay').waitFor({ state: 'detached', timeout: 180_000 }).catch(() => {});
    await page.waitForFunction(() => window.razStudio, null, { timeout: 60_000 });
    await page.waitForTimeout(Number(args.settle ?? 25) * 1000);

    const setup = await page.evaluate(({ width, height, portrait, targetKind }) => {
      const s = window.razStudio;
      s.deselect();
      const scene = s.scene();
      const camera = s.camera();
      camera.detachControl();
      camera.inertia = 0;
      // As the studio's own recorder: a portrait take keeps the width that was framed.
      if (portrait) camera.fovMode = 1; // Camera.FOVMODE_HORIZONTAL_FIXED
      scene.getEngine().setSize(width, height);
      // The game is seen from above and has no sky; at eye level the world would end in black.
      // A hazy sky colour and fog that fades the far ground into it.
      const sky = scene.clearColor.constructor;
      scene.clearColor = new sky(0.62, 0.74, 0.86, 1);
      scene.fogMode = 3; // Scene.FOGMODE_LINEAR
      scene.fogStart = 70;
      scene.fogEnd = 260;
      scene.fogColor = new scene.ambientColor.constructor(0.62, 0.74, 0.86); // a Color3, taken from one the scene has
      // The scene was composed from above, where a unit a metre over the ground does not show;
      // at eye level it floats. Every item stands on the terrain under it.
      const lifted = s.items().map((i) => ({ id: i.id, from: i.position[1], to: s.ground(i.id) }));
      const items = s.items();
      const attacker = items.find((i) => i.attackTargetId != null);
      const target = items.find((i) => i.id === attacker?.attackTargetId) ?? items[0];
      const focus = targetKind === 'attackTarget' ? target : items[0];
      window.__shot = { attacker, target, focus, alpha0: camera.alpha };
      return { attacker, target, alpha0: camera.alpha, lifted };
    }, { width, height, portrait, targetKind: shot.target });
    for (const l of setup.lifted) step(`item #${l.id} y ${l.from.toFixed(2)} -> ${l.to === null ? 'no ground' : l.to.toFixed(2)}`);
    step(`attacker #${setup.attacker?.id} -> target #${setup.target?.id} at ${setup.target?.position.map((v) => v.toFixed(1)).join(', ')}`);

    await page.evaluate(() => window.__clock.enable());

    const ffmpeg = spawn(FFMPEG, ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', out],
    { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((res, rej) => ffmpeg.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exit ${c}`)))));

    let frame = 0;
    const total = shot.segments.reduce((n, s) => n + Math.round(s.seconds * FPS), 0);
    for (const seg of shot.segments) {
      const n = Math.round(seg.seconds * FPS);
      for (let i = 0; i < n; i++) {
        const x = n > 1 ? i / (n - 1) : 1;
        const e = ease(x);
        const pose = {
          alpha: lerp(seg.cam.alpha, e), beta: lerp(seg.cam.beta, e), radius: lerp(seg.cam.radius, e),
          offset: seg.cam.offset ? lerp(seg.cam.offset, e) : 0,
          scale: lerp(seg.scale, x), actions: i === 0 ? seg.actions ?? [] : [],
        };
        const jpeg = await page.evaluate(({ pose, fps, portrait }) => {
          const s = window.razStudio;
          const { attacker, focus, alpha0 } = window.__shot;
          for (const a of pose.actions) if (a === 'fire' && attacker) s.fire(attacker.id);
          const camera = s.camera();
          const [x, y, z] = focus.position;
          camera.alpha = alpha0 + pose.alpha;
          camera.beta = pose.beta;
          camera.radius = pose.radius;
          // `offset` makes room for the code panel. In landscape the panel is on the right, so the
          // look-at point moves to the camera's right and the subject sits left of centre; in
          // portrait it is at the bottom, so the look-at point moves towards the camera and the
          // subject up the frame.
          let dx, dz;
          if (portrait) {
            dx = Math.cos(camera.alpha) * pose.offset * 1.6;
            dz = Math.sin(camera.alpha) * pose.offset * 1.6;
          } else {
            dx = -Math.sin(camera.alpha) * pose.offset; // Babylon is left-handed: up x forward
            dz = Math.cos(camera.alpha) * pose.offset;
          }
          camera.target.set(x + dx, y + 2.5, z + dz);
          window.__clock.step((1000 / fps) * pose.scale);
          const canvas = s.scene().getEngine().getRenderingCanvas();
          return canvas.toDataURL('image/jpeg', 0.93).split(',')[1];
        }, { pose, fps: FPS, portrait });
        if (!ffmpeg.stdin.write(Buffer.from(jpeg, 'base64'))) await new Promise((r) => ffmpeg.stdin.once('drain', r));
        frame++;
        if (frame % 30 === 0) step(`frame ${frame}/${total}`);
      }
    }
    ffmpeg.stdin.end();
    await done;
  });

  const probe = await probeVideo(out);
  ok(`${out}: ${probe.width}x${probe.height}, ${probe.duration.toFixed(1)} s`);
}

main().catch((e) => {
  fail(e.message);
  process.exitCode = 1;
});
