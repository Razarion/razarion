import {
  CAPTIONS_FILE, FB_POSTS_FILE, X_POSTS_FILE, YT_POSTS_FILE, readJson, writeJson,
} from './paths.mjs';
import { buildTitle, buildDescription, buildTags, DEFAULT_PRIVACY } from './youtube.mjs';
import { loadLedger, saveLedger, record, hashMedia, mediumOf } from './ledger.mjs';
import { trackedLink, onMaster } from './links.mjs';

// Instagram's caption ceiling and X's post ceiling. Facebook's is 63206, which nothing here
// approaches.
const MAX_IG = 2200;
const MAX_X = 280;

// X counts every link as 23 characters regardless of its real length.
const X_LINK_WEIGHT = 23;

export function xLength(text) {
  return text.replace(/https?:\/\/\S+/g, 'x'.repeat(X_LINK_WEIGHT)).length;
}

// The six that fit the account everywhere else, so a composed or generated post is not visibly
// different from a mirrored one.
export const BASE_HASHTAGS = ['rts', 'indiedev', 'opensource', 'webassembly', 'browsergame', 'gamedev'];

/**
 * Turns one piece of writing into the four shapes the feeds want.
 *
 * The differences are not stylistic: a link is clickable on X and Facebook and dead on Instagram,
 * Instagram is the only one that rewards hashtags, and only Instagram refuses a post without
 * media. YouTube is the odd one out - it wants a title and a description rather than a caption,
 * and it takes video only, so a text or photo post produces no entry there at all. Everything
 * else stays identical so the same thing is being said in every place.
 *
 * `written` - what lib/writer.mjs returns - replaces the one text with a text per network. `text`
 * stays the reference: it is kept as source_text and still feeds the YouTube tags.
 */
export function buildEntries({ id, date, text, link, tags = [], media = [], source = 'composed', written = null }) {
  text = onMaster(text);
  if (written) written = Object.fromEntries(Object.entries(written).map(([k, v]) => [k, onMaster(v)]));
  const hashtags = [...BASE_HASHTAGS, ...tags].slice(0, 10).map((t) => '#' + t);

  // X gets the text without the link, and it is the one network where that is the better post.
  // A link costs $0.20 an post against $0.015 without one - thirteen times the price - and X also
  // damps the reach of anything carrying one, so the link buys a smaller audience at a higher
  // price. The route to the site is the profile, the same as on Instagram.
  const xText = written ? written.x : text;
  const xFlags = [];
  if (xLength(xText) > MAX_X) xFlags.push('too-long');
  if (!media.length) xFlags.push('text-only');

  const igCaption = [written ? written.instagram : text, link ? 'Link in bio.' : null, hashtags.join(' ')]
    .filter(Boolean)
    .join('\n\n');
  const igFlags = [];
  if (igCaption.length > MAX_IG) igFlags.push('too-long');
  if (!media.length) igFlags.push('needs-card');

  // Every razarion.com link carries the post it came from (lib/links.mjs): the only way to tell a
  // visit it brings from one the ads bought.
  const fbText = written ? written.facebook : text;
  const fbMessage = link ? `${fbText}\n\n${trackedLink(link, 'fb', id)}` : fbText;

  const common = { id, date, x_url: null, status: 'review', edited: false, source };
  const copyMedia = () => media.map((m) => ({ ...m }));

  // YouTube takes video and nothing else. A photo or a text card has no entry there rather than a
  // rejected one, which is why the caller has to cope with yt being null.
  const clip = media.find((m) => m.type === 'video');
  const { title, truncated } = !clip
    ? { title: null, truncated: false }
    : written ? { title: written.youtube_title, truncated: false } : buildTitle(text);
  const yt = clip
    ? {
        ...common,
        flags: truncated ? ['title-truncated'] : [],
        notes: [],
        media: [{ ...clip }],
        title,
        description: buildDescription(written ? written.youtube_description : text, { playUrl: trackedLink('https://www.razarion.com', 'yt', id) }),
        tags: buildTags(text, tags),
        // See DEFAULT_PRIVACY in youtube.mjs: one line decides this for every new entry, and it
        // stays "private" until the compliance audit is through.
        privacy: DEFAULT_PRIVACY,
        source_text: text,
      }
    : null;

  return {
    yt,
    ig: {
      ...common,
      flags: igFlags,
      notes: [],
      needs_card: media.length === 0,
      media: copyMedia(),
      caption: igCaption,
      source_text: text,
    },
    fb: {
      ...common,
      flags: [],
      notes: link ? ['has-links'] : [],
      media: copyMedia(),
      message: fbMessage,
      source_text: text,
    },
    x: {
      ...common,
      flags: xFlags,
      notes: [],
      media: copyMedia(),
      text: xText,
      source_text: text,
    },
    lengths: { x: xLength(xText), ig: igCaption.length, fb: fbMessage.length },
    flags: { x: xFlags, ig: igFlags },
  };
}

const TARGETS = [
  { file: CAPTIONS_FILE, key: 'captions', pick: (e) => e.ig, label: 'Instagram' },
  { file: FB_POSTS_FILE, key: 'posts', pick: (e) => e.fb, label: 'Facebook' },
  { file: X_POSTS_FILE, key: 'posts', pick: (e) => e.x, label: 'X' },
  { file: YT_POSTS_FILE, key: 'videos', pick: (e) => e.yt, label: 'YouTube' },
];

/**
 * Appends the entries to the review files the publishers already read.
 *
 * Writing into those rather than into a file of its own is what makes the rest of the pipeline
 * work unchanged: the same review gate, the same upload step, the same publishers. A target whose
 * entry is null - YouTube, for anything that is not a clip - is skipped rather than given an empty
 * one, so nothing sits in that queue that could never go out.
 */
/**
 * writeEntries plus a record in the content ledger (lib/ledger.mjs), which is what every producer
 * should call: the ledger is only worth consulting if nothing bypasses it.
 *
 * `format` names the recipe the post came from, `subject` what it was about in a form the format
 * compares against later. The media are hashed, so the same clip handed in again under another
 * name is recognised.
 */
export async function writeAndRecord(entries, { format, subject = null, summary = null, tone = null, auto = false, video = null, hook = null }) {
  const post = entries.x || entries.fb || entries.ig;
  const written = writeEntries(entries);
  const ledger = loadLedger();
  record(ledger, {
    id: post.id,
    format,
    subject,
    date: post.date,
    medium: mediumOf(post.media),
    media: await hashMedia(post.media),
    summary: summary ?? post.source_text,
    tone,
    auto,
    video,
    hook,
  });
  saveLedger(ledger);
  return written;
}

export function writeEntries(entries) {
  const written = [];
  for (const target of TARGETS) {
    const entry = target.pick(entries);
    if (!entry) continue;
    const doc = readJson(target.file, { generated_at: null, counts: {}, [target.key]: [] });
    const list = doc[target.key] || (doc[target.key] = []);
    if (list.some((e) => e.id === entry.id)) {
      throw new Error(`${target.label}: an entry with id ${entry.id} already exists.`);
    }
    list.push(entry);
    list.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    writeJson(target.file, doc);
    written.push(target.label);
  }
  return written;
}
