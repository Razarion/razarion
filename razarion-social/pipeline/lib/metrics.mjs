// What each published post reached, per network, read back from the networks themselves.
//
// The ledger knows what a post was (format, tone, medium) and the posted_*.json files know where
// it went; this adds how far it got. Together they answer the question the formats and tones
// were recorded for: which of them carry.
//
// Numbers settle. A post collects nearly all of its reach in its first days, so a snapshot taken
// at SETTLED_DAYS or later is kept as final and the post is not asked again - which matters on X,
// where every post read costs money.
//
// The measures, chosen to be comparable within a network (never across networks):
//   reach         X impressions, Instagram reach, Facebook unique viewers, YouTube views (not
//                 unique - the Data API counts plays, people are only in YouTube Analytics)
//   interactions  likes, replies/comments, reposts/shares, saves/bookmarks - whatever the network
//                 counts as someone doing something with the post
//
// YouTube was left out while the uploads were private; they have gone out public since 2026-10-09
// (DEFAULT_PRIVACY in youtube.mjs). Measured since 2026-12-22. Only views are read: a video that
// was private when measured shows what its few viewers did, not a lack of audience.

import { join } from 'node:path';
import {
  STATE_DIR, POSTED_FILE, POSTED_FB_FILE, POSTED_X_FILE, POSTED_YT_FILE, readJson, writeJson,
} from './paths.mjs';
import { loadLedger } from './ledger.mjs';
import * as instagram from './instagram.mjs';
import * as facebook from './facebook.mjs';
import { USD_PER_READ } from './x.mjs';
import { googleAccessToken } from '../../src/auth/google.mjs';
import { env } from '../../src/config.mjs';

export const METRICS_FILE = join(STATE_DIR, 'metrics.json');
export const SETTLED_DAYS = 7;
const DAY = 86_400_000;

export function loadMetrics() {
  return readJson(METRICS_FILE, { version: 1, items: {} });
}

export function saveMetrics(metrics) {
  writeJson(METRICS_FILE, metrics);
}

function ageDays(publishedAt, now) {
  return Math.round(((now - Date.parse(publishedAt)) / DAY) * 10) / 10;
}

export function isSettled(snapshot) {
  return !!snapshot && snapshot.age_days >= SETTLED_DAYS;
}

/**
 * Every published post per network: its id in the review files, its id on the network and when
 * it went out there. X also carries the posts of the account from before the pipeline - the
 * originals the backfill mirrored - because they are what the pipeline's posts are compared with.
 */
export function publishedPosts() {
  const out = { x: [], ig: [], fb: [], yt: [] };

  for (const [id, rec] of Object.entries(readJson(POSTED_X_FILE, { posted: {} }).posted || {})) {
    out.x.push({ id, remoteId: rec.x_id, publishedAt: rec.published_at });
  }
  const known = new Set(out.x.map((p) => p.id));
  for (const item of loadLedger().items) {
    if (item.format === 'mirrored' && /^\d+$/.test(item.id) && !known.has(item.id)) {
      out.x.push({ id: item.id, remoteId: item.id, publishedAt: item.date });
    }
  }
  for (const [id, rec] of Object.entries(readJson(POSTED_FILE, { posted: {} }).posted || {})) {
    if (rec.ig_media_id) out.ig.push({ id, remoteId: rec.ig_media_id, publishedAt: rec.published_at });
  }
  // A few backfilled videos were recorded by their bare video id; insights only answer to the
  // page-scoped post id, which is the page id and that id joined by an underscore.
  const [pageId] = facebook.pageCredentials();
  for (const [id, rec] of Object.entries(readJson(POSTED_FB_FILE, { posted: {} }).posted || {})) {
    if (!rec.fb_post_id) continue;
    const remoteId = rec.fb_post_id.includes('_') ? rec.fb_post_id : `${pageId}_${rec.fb_post_id}`;
    out.fb.push({ id, remoteId, publishedAt: rec.published_at });
  }
  for (const [id, rec] of Object.entries(readJson(POSTED_YT_FILE, { posted: {} }).posted || {})) {
    if (rec.video_id && rec.published_at) out.yt.push({ id, remoteId: rec.video_id, publishedAt: rec.published_at });
  }
  return out;
}

// X: one request per hundred posts, billed per post returned.
async function fetchX(posts, now) {
  const token = env.X_BEARER_TOKEN;
  if (!token) throw new Error('X_BEARER_TOKEN is missing in razarion-social/.env - X is not measured.');
  const result = new Map();
  let reads = 0;
  for (let i = 0; i < posts.length; i += 100) {
    const batch = posts.slice(i, i + 100);
    const url = `https://api.x.com/2/tweets?ids=${batch.map((p) => p.remoteId).join(',')}&tweet.fields=public_metrics`;
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`X: HTTP ${res.status} ${JSON.stringify(body?.detail ?? body?.title ?? body).slice(0, 200)}`);
    const byRemote = new Map((body.data || []).map((t) => [t.id, t.public_metrics]));
    reads += byRemote.size;
    for (const p of batch) {
      const m = byRemote.get(p.remoteId);
      if (!m) continue; // deleted, or not visible to an app token
      result.set(p.id, {
        at: now.toISOString(),
        age_days: ageDays(p.publishedAt, now),
        reach: m.impression_count,
        interactions: m.like_count + m.reply_count + m.retweet_count + m.quote_count + m.bookmark_count,
        likes: m.like_count,
        replies: m.reply_count,
        reposts: m.retweet_count + m.quote_count,
        bookmarks: m.bookmark_count,
      });
    }
  }
  return { result, cost: reads * USD_PER_READ };
}

// Instagram: one insights call per post. "views" is newer than the rest and not offered for every
// media type, so a refusal is retried without it. The reel metrics - the share of viewers who
// swiped away within three seconds, and the average time watched - exist for reels only, and are
// what says whether the first seconds of a clip work (lib/finish.mjs).
const IG_METRICS = [
  'reach,views,likes,comments,shares,saved,ig_reels_avg_watch_time,reels_skip_rate',
  'reach,views,likes,comments,shares,saved',
  'reach,likes,comments,shares,saved',
];

async function fetchInstagram(posts, now) {
  const [, token] = instagram.credentials();
  const result = new Map();
  const failures = [];
  for (const p of posts) {
    let data = null;
    let error = null;
    for (const metric of IG_METRICS) {
      try {
        data = (await instagram.get(`/${p.remoteId}/insights`, { metric, access_token: token })).data;
        break;
      } catch (err) {
        error = err;
      }
    }
    if (!data) {
      failures.push(`${p.id}: ${String(error?.message).split('\n')[0]}`);
      continue;
    }
    const v = Object.fromEntries(data.map((d) => [d.name, d.values?.[0]?.value ?? d.total_value?.value ?? 0]));
    result.set(p.id, {
      at: now.toISOString(),
      age_days: ageDays(p.publishedAt, now),
      reach: v.reach ?? 0,
      views: v.views ?? null,
      interactions: (v.likes ?? 0) + (v.comments ?? 0) + (v.shares ?? 0) + (v.saved ?? 0),
      likes: v.likes ?? 0,
      comments: v.comments ?? 0,
      shares: v.shares ?? 0,
      saved: v.saved ?? 0,
      ...(v.reels_skip_rate != null ? { skip_rate: v.reels_skip_rate } : {}),
      ...(v.ig_reels_avg_watch_time != null ? { avg_watch_s: Math.round(v.ig_reels_avg_watch_time / 100) / 10 } : {}),
    });
  }
  return { result, failures };
}

// Facebook: the counts come from the post, the views from its insights. Meta retired
// post_impressions in 2025; post_media_view and post_total_media_view_unique replaced them.
async function fetchFacebook(posts, now) {
  const [, token] = facebook.pageCredentials();
  const result = new Map();
  const failures = [];
  for (const p of posts) {
    try {
      const post = await facebook.get(`/${p.remoteId}`, {
        fields: 'shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)',
        access_token: token,
      });
      const insights = await facebook.get(`/${p.remoteId}/insights`, {
        metric: 'post_media_view,post_total_media_view_unique,post_clicks',
        access_token: token,
      });
      // A metric can come back twice (lifetime and another period); the first is the lifetime one.
      const v = {};
      for (const d of insights.data || []) v[d.name] ??= d.values?.[0]?.value ?? 0;
      const reactions = post.reactions?.summary?.total_count ?? 0;
      const comments = post.comments?.summary?.total_count ?? 0;
      const shares = post.shares?.count ?? 0;
      result.set(p.id, {
        at: now.toISOString(),
        age_days: ageDays(p.publishedAt, now),
        reach: v.post_total_media_view_unique ?? 0,
        views: v.post_media_view ?? null,
        interactions: reactions + comments + shares,
        reactions,
        comments,
        shares,
        clicks: v.post_clicks ?? 0,
      });
    } catch (err) {
      failures.push(`${p.id}: ${String(err.message).split('\n')[0]}`);
    }
  }
  return { result, failures };
}

// YouTube: the Data API's public counts, fifty videos a request at one quota unit each - against
// the 10 000 a day an upload (1 600) also draws on, a full refresh of ~400 videos costs 8. Views,
// not people: unique viewers exist only in YouTube Analytics, which needs a scope the stored login
// was not given (src/auth/google.mjs).
async function fetchYouTube(posts, now) {
  const token = await googleAccessToken();
  const result = new Map();
  const failures = [];
  for (let i = 0; i < posts.length; i += 50) {
    const batch = posts.slice(i, i + 50);
    const url = `https://www.googleapis.com/youtube/v3/videos?part=statistics,status&id=${batch.map((p) => p.remoteId).join(',')}`;
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`YouTube: HTTP ${res.status} ${JSON.stringify(body?.error?.message ?? body).slice(0, 200)}`);
    const byRemote = new Map((body.items || []).map((v) => [v.id, v]));
    for (const p of batch) {
      const v = byRemote.get(p.remoteId);
      if (!v) {
        failures.push(`${p.id}: video ${p.remoteId} not found (deleted?)`);
        continue;
      }
      const st = v.statistics || {};
      const likes = Number(st.likeCount ?? 0);
      const comments = Number(st.commentCount ?? 0);
      result.set(p.id, {
        at: now.toISOString(),
        age_days: ageDays(p.publishedAt, now),
        reach: Number(st.viewCount ?? 0),
        interactions: likes + comments,
        likes,
        comments,
        privacy: v.status?.privacyStatus ?? null,
      });
    }
  }
  return { result, failures };
}

export const FETCHERS = { x: fetchX, ig: fetchInstagram, fb: fetchFacebook, yt: fetchYouTube };
export const NETWORK_LABELS = { x: 'X', ig: 'Instagram', fb: 'Facebook', yt: 'YouTube' };
