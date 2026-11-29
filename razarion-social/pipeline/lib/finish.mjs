// The last pass over a battle or moment clip before it is posted: a line of text in the first
// seconds, music under the whole of it, and a closing band that says how it ended.
//
// Why (Instagram insights, 172 reels 2026-10-01..11-28): battles and moments lost 77 % of their
// viewers in the first three seconds and were watched for about 3 s; Instagram stops showing a reel
// that loses its first test audience that fast, so they stuck at ~108 people each. The five devlogs
// that went to 500-2400 lost 35-43 %, and each had what the pipeline's clips had not - a sentence in
// the first frame that says what to watch for, music, and an outcome at the end. A clip recorded
// off the game's canvas has no sound at all; the reel got a silent track (lib/video.mjs).
//
// One encode does all of it, and with a fixed frame rate: the recorder's takes carry timestamps
// that ffprobe reads as 30 000 fps, and a cut copied with them came out at 525 Mbit/s - a 3 GB
// file for 47 s, which X refused ("media processing failed").
//
// The music is the devlogs' track, "Inspired" by Kevin MacLeod, CC BY 4.0, credited in the closing
// band (see credit_in_video.mjs - never in the post texts). Each clip starts at its own place in
// the track, chosen from its file name, so two posts in a row do not open on the same bar.

import { execFile } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createCanvas } from '@napi-rs/canvas';
import { FFMPEG, probeVideo } from './video.mjs';
import { COLORS, FONT, wrap } from './card.mjs';
import { DATA_DIR } from './paths.mjs';

const execFileAsync = promisify(execFile);

/** What the ledger records as `video` for a finished clip, so the report can compare it. */
export const FINISH_VERSION = 'finished-v1';

export const MUSIC = {
  file: join(DATA_DIR, 'showcase', 'music', 'Inspired.mp3'),
  credit: 'Music: "Inspired" by Kevin MacLeod (incompetech.com) · CC BY 4.0',
  title: '"Inspired" by Kevin MacLeod',
  licence: 'incompetech.com · licensed under CC BY 4.0',
  // The track is 4:46 and evenly loud until 4:30; a start past 4:10 could run into its fade.
  usableSeconds: 250,
};

const HOOK_SECONDS = 2.8;
const END_SECONDS = 3;
const FPS = 30;

/** A start in the track that depends only on the name: the same clip always gets the same music. */
export function musicOffset(name, usable = MUSIC.usableSeconds) {
  let h = 0;
  for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % usable;
}

/**
 * A full-frame transparent picture with one band of text on it. `at` is where the band's middle
 * sits, as a share of the height. Reels cover the top ~12 % with the account header and the bottom
 * ~25 % with the caption and buttons, so both bands stay between.
 */
function bandPng(width, height, { lines: text, at, size, color, sub = null, subColor = COLORS.text, credit = null }) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const maxWidth = width * 0.84;

  ctx.font = `700 ${size}px ${FONT}`;
  const lines = balancedWrap(ctx, text, maxWidth).slice(0, 3);
  const lineHeight = Math.round(size * 1.18);
  const subSize = Math.round(size * 0.5);
  const subHeight = sub ? Math.round(subSize * 1.6) : 0;
  const pad = Math.round(size * 0.45);
  const boxHeight = lines.length * lineHeight + subHeight + pad * 2;
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), sub ? (ctx.font = `500 ${subSize}px ${FONT}`, ctx.measureText(sub).width) : 0);
  const boxWidth = Math.min(width * 0.94, widest + pad * 2.4);
  const top = Math.round(height * at - boxHeight / 2);

  ctx.fillStyle = 'rgba(12,10,9,0.72)';
  roundRect(ctx, (width - boxWidth) / 2, top, boxWidth, boxHeight, Math.round(size * 0.3));
  ctx.fill();
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect((width - boxWidth) / 2, top, Math.max(6, Math.round(size * 0.1)), boxHeight);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.fillStyle = color;
  lines.forEach((l, i) => ctx.fillText(l, width / 2, top + pad + lineHeight * (i + 0.5)));
  if (sub) {
    ctx.font = `500 ${subSize}px ${FONT}`;
    ctx.fillStyle = subColor;
    ctx.fillText(sub, width / 2, top + pad + lines.length * lineHeight + subHeight / 2);
  }
  if (credit) {
    const creditSize = Math.round(Math.min(width, height) * 0.024);
    ctx.font = `400 ${creditSize}px ${FONT}`;
    const w = ctx.measureText(credit).width;
    const y = top + boxHeight + creditSize * 1.6;
    ctx.fillStyle = 'rgba(12,10,9,0.6)';
    ctx.fillRect((width - w) / 2 - creditSize * 0.6, y - creditSize * 0.85, w + creditSize * 1.2, creditSize * 1.7);
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(credit, width / 2, y);
  }
  return canvas.toBuffer('image/png');
}

/** Wrapped as narrow as the same number of lines allows, so no word is left alone on the last. */
function balancedWrap(ctx, text, maxWidth) {
  const lines = wrap(ctx, text, maxWidth);
  if (lines.length < 2) return lines;
  let width = maxWidth;
  while (width > maxWidth * 0.4 && wrap(ctx, text, width - 10).length === lines.length) width -= 10;
  return wrap(ctx, text, width);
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

/**
 * Writes the finished copy of `input` to `output`: `hook` over the first seconds, `payoff` and
 * the call to play in a band over the last, the music under all of it. Either line may be null.
 * Returns the probe of the result.
 */
export async function finishClip(input, output, { hook = null, payoff = null, music = MUSIC } = {}) {
  const probe = await probeVideo(input);
  if (!probe) throw new Error(`${input} is not readable.`);
  if (!existsSync(music.file)) throw new Error(`The music is missing: ${music.file}`);
  const { width, height, duration } = probe;
  const portrait = height > width;
  // A share of the shorter side would make the landscape text tiny on a phone; the reel is read at
  // arm's length, the landscape copy on a desktop.
  const size = Math.round(portrait ? width * 0.072 : height * 0.075);

  const hookPng = `${output}.hook.png`;
  const endPng = `${output}.end.png`;
  writeFileSync(hookPng, hook
    ? bandPng(width, height, { lines: hook, at: portrait ? 0.2 : 0.17, size, color: COLORS.text })
    : bandPng(1, 1, { lines: '', at: 0, size: 1, color: 'transparent' }));
  writeFileSync(endPng, bandPng(width, height, {
    lines: payoff || 'Razarion',
    at: portrait ? 0.56 : 0.5,
    size: Math.round(size * 0.9),
    color: COLORS.accent,
    sub: 'Play free in your browser · razarion.com',
    credit: music.credit,
  }));

  const endFrom = Math.max(0, duration - END_SECONDS).toFixed(2);
  const fadeOut = Math.max(0, duration - 1.5).toFixed(2);
  const offset = musicOffset(output);
  try {
    await execFileAsync(FFMPEG, [
      '-y', '-v', 'error',
      '-i', input,
      '-loop', '1', '-i', hookPng,
      '-loop', '1', '-i', endPng,
      '-ss', String(offset), '-i', music.file,
      '-filter_complex', [
        `[0:v]fps=${FPS},setsar=1[base]`,
        hook ? `[base][1:v]overlay=0:0:shortest=1:enable='lt(t,${HOOK_SECONDS})'[hooked]` : '[base]null[hooked]',
        `[hooked][2:v]overlay=0:0:shortest=1:enable='gte(t,${endFrom})',format=yuv420p[v]`,
        `[3:a]atrim=0:${duration.toFixed(2)},asetpts=PTS-STARTPTS,afade=t=in:d=0.4,afade=t=out:st=${fadeOut}:d=1.5,volume=0.85[a]`,
      ].join(';'),
      '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium', '-crf', '21',
      '-maxrate', '10M', '-bufsize', '20M', '-r', String(FPS),
      '-c:a', 'aac', '-b:a', '128k', '-ar', '44100',
      '-t', duration.toFixed(2),
      '-movflags', '+faststart',
      output,
    ], { maxBuffer: 32 * 1024 * 1024 });
  } finally {
    rmSync(hookPng, { force: true });
    rmSync(endPng, { force: true });
  }
  const after = await probeVideo(output);
  if (!after || after.duration < duration * 0.9 || !after.hasAudio) throw new Error(`The finished copy of ${input} came out broken.`);
  return after;
}

/**
 * Finishes every master of a post's video media in place of the plain cut: `<cut>-final.mp4`
 * next to it, and the media item pointing there. Returns the media, changed.
 */
export async function finishMedia(media, { hook, payoff }, { toRelative, resolve, onStep = () => {} }) {
  for (const item of media) {
    if (item.type !== 'video') continue;
    for (const shape of ['portrait', 'landscape']) {
      if (!item[shape]) continue;
      const input = resolve(item[shape]);
      const output = input.replace(/\.mp4$/i, '-final.mp4');
      const probe = await finishClip(input, output, { hook, payoff });
      onStep(`finished ${shape}: ${probe.duration.toFixed(1)} s, ${(probe.bytes * 8 / probe.duration / 1e6).toFixed(1)} Mbit/s, music from ${musicOffset(output)} s`);
      const wasFile = item.file === item[shape];
      item[shape] = toRelative(output);
      if (wasFile) item.file = item[shape];
    }
  }
  return media;
}
