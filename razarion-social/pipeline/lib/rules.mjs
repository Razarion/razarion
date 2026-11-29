// What each network takes of the unattended posts: which formats, and how many in how many days.
// The rules are in the settings (lib/schedule.mjs, `rules`); lib/approve.mjs asks here before it
// approves an entry, and skips the entry when a rule turns it away. Skipped rather than held: a
// network that gets one post a day out of three must not build a backlog it works off for weeks,
// oldest first.
//
// A limit counts what is out in the window already (posted_*.json, published_at) and what is
// approved and still waiting, so a post approved now cannot overshoot it once it goes out.
//
// Why there are rules at all (2026-11-29): at ~100 posts a week per network, three quarters of them
// recorder moments, Facebook's reach per post fell from ~300 to 2-3 and X's from ~30 to 6, while
// Instagram's held at ~110; YouTube's moments got 5 views each.

import { readJson } from './paths.mjs';
import { REVIEW_TARGETS } from './queue.mjs';

const DAY = 86_400_000;

/** The rule for one network, or one that takes everything. */
export function ruleOf(settings, net) {
  return settings.rules?.[net] ?? { formats: null, limit: null, momentsPerDay: Infinity };
}

/** Whether a network takes a format at all - before any count. */
export function takesFormat(settings, net, format) {
  const rule = ruleOf(settings, net);
  if (rule.formats && !rule.formats.includes(format)) return false;
  return format !== 'moment' || rule.momentsPerDay > 0;
}

/**
 * How many entries on `net` are out within the last `days`, or approved and waiting, among those
 * `which` accepts. `entries` is the network's review list as it stands now, so approvals made
 * earlier in the same run count.
 */
function used(net, entries, days, which, now) {
  const posted = readJson(REVIEW_TARGETS[net].posted, { posted: {} }).posted || {};
  let n = 0;
  for (const e of entries) {
    if (!which(e.id)) continue;
    const rec = posted[e.id];
    if (rec) {
      if (now - Date.parse(rec.published_at) < days * DAY) n++;
    } else if (e.status === 'ok') {
      n++;
    }
  }
  return n;
}

/**
 * Why `net` does not take this unattended post, or null when it does.
 * `ledger` is id -> ledger item, `entries` the network's review list.
 */
export function ruleReason(settings, net, item, entries, ledger, now = Date.now()) {
  const rule = ruleOf(settings, net);
  const format = item?.format;
  if (!takesFormat(settings, net, format)) return `rule: ${net} takes no ${format}`;
  const others = (id) => id !== item.id;
  if (format === 'moment' && Number.isFinite(rule.momentsPerDay)) {
    const n = used(net, entries, 1, (id) => others(id) && ledger.get(id)?.format === 'moment', now);
    if (n >= rule.momentsPerDay) return `rule: ${net} had ${n} moment(s) in 24 h, ${rule.momentsPerDay} is the limit`;
  }
  if (rule.limit) {
    const n = used(net, entries, rule.limit.days, others, now);
    if (n >= rule.limit.posts) return `rule: ${net} had ${n} post(s) in ${rule.limit.days} day(s), ${rule.limit.posts} is the limit`;
  }
  return null;
}

/** The networks that would take a moment right now - none means it is not worth making. */
export function netsForMoment(settings, ledger, now = Date.now()) {
  const probe = { id: null, format: 'moment' };
  return Object.entries(REVIEW_TARGETS).filter(([net, t]) => {
    if (!settings.networks[net]) return false;
    const entries = readJson(t.file, { [t.key]: [] })[t.key] || [];
    return !ruleReason(settings, net, probe, entries, ledger, now);
  }).map(([net]) => net);
}
