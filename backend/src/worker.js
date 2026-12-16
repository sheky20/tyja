/* TYJA backend — Cloudflare Worker.
   Hourly cron wake-up sender + tiny HTTP API + admin + API.Bible proxy.
   Privacy: D1 holds only anonymous push subscriptions, timezone, rhythm
   choice, last-active. Wake-up payloads are content-light {type,slot,date};
   the phone composes all personal words locally (see ../sw.js). */

import { normalizeRhythm, isValidTimeZone, duePushes } from './rhythm.js';
import { sendPush, vapidConfigured, base64UrlDecode } from './push.js';

const ALLOWED_ORIGINS = new Set([
  'https://sheky20.github.io',
  'https://tyja.vercel.app'
]);
const FEATURE_DEFAULTS = {
  dailyPsalm: true, rantToJesus: true, rhythmChoice: true,
  streaks: true, morningMotivation: true, sundaySummary: true
};
const MAX_BODY_BYTES = 8192;

/* Basic per-isolate rate limiting (abuse brake, not a security boundary;
   Cloudflare's own limits sit in front). */
const rateBuckets = new Map();
function rateLimited(request, route, limitPerMinute) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const key = route + ':' + ip;
  const now = Date.now();
  const bucket = (rateBuckets.get(key) || []).filter(t => now - t < 60000);
  bucket.push(now);
  rateBuckets.set(key, bucket);
  return bucket.length > limitPerMinute;
}

function corsHeaders(request) {
  const origin = request.headers.get('origin') || '';
  const allowed = ALLOWED_ORIGINS.has(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return allowed ? {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  } : { 'Vary': 'Origin' };
}

function json(request, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(request) }
  });
}

async function readJsonBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return { error: 'payload too large', status: 413 };
  if (!text) return { body: {} };
  try { return { body: JSON.parse(text) }; }
  catch (e) { return { error: 'invalid JSON', status: 400 }; }
}

function validateSubscriptionInput(body) {
  const sub = body && (body.subscription || body);
  const endpoint = sub && sub.endpoint;
  const keys = (sub && sub.keys) || {};
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return null;
  let url;
  try { url = new URL(endpoint); } catch (e) { return null; }
  if (url.protocol !== 'https:') return null;
  try {
    if (base64UrlDecode(keys.p256dh).length !== 65) return null;
    if (base64UrlDecode(keys.auth).length < 16) return null;
  } catch (e) { return null; }
  const timezone = body.timezone;
  if (!isValidTimeZone(timezone)) return null;
  return {
    endpoint, p256dh: keys.p256dh, auth: keys.auth, timezone,
    rhythm: normalizeRhythm(body.rhythm)
  };
}

async function getSetting(env, key, fallback) {
  const row = await env.DB.prepare(
    'SELECT value FROM settings WHERE key = ?').bind(key).first();
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch (e) { return fallback; }
}
async function setSetting(env, key, value) {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value,
       updated_at = excluded.updated_at`)
    .bind(key, JSON.stringify(value), new Date().toISOString()).run();
}
async function getFeatures(env) {
  const stored = await getSetting(env, 'features', {});
  return { ...FEATURE_DEFAULTS, ...(stored || {}) };
}
/* Anonymous push delivery receipts (diagnostic, 16 Dec 2026): the service
   worker POSTs {endpoint,type,slot,date,shown} after each wake-up so we can
   tell delivery apart from display. Stored in settings only — no personal
   words ever. Per-phone key is a SHA-256 of the already-stored endpoint. */
async function receiptKeyFor(endpoint) {
  if (typeof endpoint !== 'string' || !endpoint) return null;
  const digest = await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(endpoint));
  const hex = [...new Uint8Array(digest)]
    .map(b => b.toString(16).padStart(2, '0')).join('');
  return 'receipt:' + hex;
}
async function getLastReceipt(env, endpoint) {
  const key = await receiptKeyFor(endpoint);
  if (key) {
    const own = await getSetting(env, key, null);
    if (own) return own;
  }
  return getSetting(env, 'lastPushReceipt', null);
}
function licensedBibleStatus(env) {
  const configured = Boolean(env.API_BIBLE_KEY);
  return { configured, versions: configured ? ['AMP', 'MSG', 'NLT', 'KJV'] : [] };
}

async function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b)))
  ]);
  const va = new Uint8Array(ha), vb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}
async function isAdmin(request, env) {
  if (!env.ADMIN_TOKEN) return false;
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  return token.length > 0 && timingSafeEqual(token, env.ADMIN_TOKEN);
}

/* ---------------- API.Bible proxy (licensed AMP/MSG/NLT/KJV) ----------------
   The API key lives only in the Worker secret API_BIBLE_KEY. Bible IDs are
   discovered from /bibles (matched by abbreviation) and cached per isolate,
   so no edition ID is hard-coded wrong. Attribution + FUMS token are
   returned to the client, which displays attribution and reports FUMS. */
let bibleIdCache = { at: 0, ids: {} };
async function bibleIdFor(env, version, fetchImpl) {
  const override = env['API_BIBLE_' + version + '_ID'];
  if (override) return override;
  if (Date.now() - bibleIdCache.at < 24 * 3600 * 1000 &&
      bibleIdCache.ids[version]) return bibleIdCache.ids[version];
  const res = await (fetchImpl || fetch)('https://rest.api.bible/v1/bibles', {
    headers: { 'api-key': env.API_BIBLE_KEY }
  });
  if (!res.ok) throw new Error('api.bible list ' + res.status);
  const data = await res.json();
  const ids = {};
  for (const bible of data.data || []) {
    const abbr = String(bible.abbreviation || '').toUpperCase();
    const lang = bible.language && bible.language.id;
    if (['AMP', 'MSG', 'NLT', 'KJV'].includes(abbr) && (!lang || lang === 'eng') &&
        !ids[abbr]) ids[abbr] = bible.id;
  }
  bibleIdCache = { at: Date.now(), ids };
  return ids[version] || null;
}

async function handleBible(request, env, version, reference, fetchImpl) {
  if (!['AMP', 'MSG', 'NLT', 'KJV'].includes(version)) {
    return json(request, 404, { error: 'unknown version' });
  }
  if (!env.API_BIBLE_KEY) {
    return json(request, 503, { error: 'licensed versions not configured yet' });
  }
  if (!/^[1-3]?[A-Z]{2,3}\.\d{1,3}\.\d{1,3}$/.test(reference)) {
    return json(request, 400, { error: 'reference must look like JHN.3.16' });
  }
  try {
    const bibleId = await bibleIdFor(env, version, fetchImpl);
    if (!bibleId) {
      return json(request, 503, {
        error: version + ' is not enabled on the API.Bible account yet' });
    }
    const url = 'https://rest.api.bible/v1/bibles/' + bibleId +
      '/verses/' + reference +
      '?content-type=text&include-notes=false&include-titles=false' +
      '&include-chapter-numbers=false&include-verse-numbers=false' +
      '&include-verse-spans=false&fums-version=3';
    const res = await (fetchImpl || fetch)(url, {
      headers: { 'api-key': env.API_BIBLE_KEY }
    });
    if (res.status === 404) return json(request, 404, { error: 'verse not found' });
    if (!res.ok) return json(request, 502, { error: 'Bible provider error' });
    const data = await res.json();
    const verse = data.data || {};
    const text = String(verse.content || '')
      .replace(/^\s*\[?\d+\]?\s*/, '').replace(/\s+/g, ' ').trim();
    return json(request, 200, {
      version, reference, text,
      referenceLabel: verse.reference || reference,
      copyright: verse.copyright || '',
      attribution: (verse.copyright || '') +
        ' Scripture text via API.Bible (api.bible).',
      fumsToken: (data.meta && data.meta.fumsToken) || null
    });
  } catch (e) {
    return json(request, 502, { error: 'Bible provider unreachable' });
  }
}

/* ------------------------------ HTTP API ------------------------------ */
export async function handleRequest(request, env, fetchImpl) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method;

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (path === '/' && method === 'GET') {
    return json(request, 200, {
      ok: true, service: 'tyja-backend',
      pushConfigured: vapidConfigured(env),
      licensedBible: licensedBibleStatus(env)
    });
  }
  if (path === '/vapid-public-key' && method === 'GET') {
    if (!env.VAPID_PUBLIC_KEY) {
      return json(request, 503, { error: 'push not configured yet' });
    }
    return json(request, 200, { publicKey: env.VAPID_PUBLIC_KEY });
  }
  if (path === '/announcement' && method === 'GET') {
    const [announcement, features, lastPushReceipt] = await Promise.all([
      getSetting(env, 'announcement', null), getFeatures(env),
      getSetting(env, 'lastPushReceipt', null)
    ]);
    return json(request, 200, {
      announcement, features, licensedBible: licensedBibleStatus(env),
      lastPushReceipt
    });
  }
  const bibleMatch = /^\/bible\/([A-Za-z]+)\/(.+)$/.exec(path);
  if (bibleMatch && method === 'GET') {
    if (rateLimited(request, 'bible', 60)) {
      return json(request, 429, { error: 'too many requests' });
    }
    return handleBible(request, env, bibleMatch[1].toUpperCase(),
      decodeURIComponent(bibleMatch[2]), fetchImpl);
  }

  if (method === 'POST' &&
      ['/subscribe', '/unsubscribe', '/heartbeat', '/push-receipt']
        .includes(path)) {
    if (rateLimited(request, path, 30)) {
      return json(request, 429, { error: 'too many requests' });
    }
    const { body, error, status } = await readJsonBody(request);
    if (error) return json(request, status, { error });
    const now = new Date().toISOString();

    if (path === '/push-receipt') {
      const type = ['hourly', 'morning', 'sunday', 'test'].includes(body.type)
        ? body.type : 'hourly';
      const receipt = {
        at: now, type,
        slot: (typeof body.slot === 'number' && body.slot >= 0 &&
               body.slot <= 23) ? body.slot : null,
        date: /^\d{4}-\d{2}-\d{2}$/.test(body.date || '') ? body.date : null,
        shown: body.shown === true
      };
      await setSetting(env, 'lastPushReceipt', receipt);
      const key = await receiptKeyFor(body.endpoint);
      if (key) await setSetting(env, key, receipt);
      return json(request, 200, { ok: true, receipt });
    }

    if (path === '/unsubscribe') {
      const endpoint = body.endpoint ||
        (body.subscription && body.subscription.endpoint);
      if (typeof endpoint !== 'string') {
        return json(request, 400, { error: 'endpoint required' });
      }
      await env.DB.prepare('DELETE FROM subscriptions WHERE endpoint = ?')
        .bind(endpoint).run();
      return json(request, 200, { ok: true });
    }

    if (path === '/heartbeat') {
      const endpoint = body.endpoint ||
        (body.subscription && body.subscription.endpoint);
      if (typeof endpoint !== 'string' ||
          (body.timezone && !isValidTimeZone(body.timezone))) {
        return json(request, 400, { error: 'invalid heartbeat' });
      }
      const rhythm = normalizeRhythm(body.rhythm);
      const result = await env.DB.prepare(
        `UPDATE subscriptions
           SET last_active_at = ?, timezone = COALESCE(?, timezone),
               rhythm_mode = ?, rhythm_count = ?
         WHERE endpoint = ?`)
        .bind(now, body.timezone || null, rhythm.mode, rhythm.count, endpoint)
        .run();
      const changed = result && result.meta && result.meta.changes;
      const lastReceipt = await getLastReceipt(env, endpoint);
      return json(request, 200, {
        ok: true, known: Boolean(changed), lastReceipt });
    }

    // /subscribe
    if (!vapidConfigured(env)) {
      return json(request, 503, { error: 'push not configured yet' });
    }
    const input = validateSubscriptionInput(body);
    if (!input) return json(request, 400, { error: 'invalid subscription' });
    const row = await env.DB.prepare(
      `INSERT INTO subscriptions
         (id, endpoint, p256dh, auth, timezone, rhythm_mode, rhythm_count,
          created_at, last_active_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         p256dh = excluded.p256dh, auth = excluded.auth,
         timezone = excluded.timezone, rhythm_mode = excluded.rhythm_mode,
         rhythm_count = excluded.rhythm_count,
         last_active_at = excluded.last_active_at
       RETURNING id`)
      .bind(crypto.randomUUID(), input.endpoint, input.p256dh, input.auth,
        input.timezone, input.rhythm.mode, input.rhythm.count, now, now)
      .first();
    return json(request, 200, { ok: true, id: row && row.id });
  }

  /* ------------------------------ admin ------------------------------ */
  if (path.startsWith('/admin/')) {
    if (rateLimited(request, 'admin', 60)) {
      return json(request, 429, { error: 'too many requests' });
    }
    if (!(await isAdmin(request, env))) {
      return json(request, 401, { error: 'admin token required' });
    }
    if (path === '/admin/stats' && method === 'GET') {
      const nowMs = Date.now();
      const since = ms => new Date(nowMs - ms).toISOString();
      const [total, today, week, month, rhythms, features, announcement,
             lastPushReceipt] =
        await Promise.all([
          env.DB.prepare('SELECT COUNT(*) AS n FROM subscriptions').first(),
          env.DB.prepare(
            'SELECT COUNT(*) AS n FROM subscriptions WHERE last_active_at >= ?')
            .bind(since(24 * 3600 * 1000)).first(),
          env.DB.prepare(
            'SELECT COUNT(*) AS n FROM subscriptions WHERE last_active_at >= ?')
            .bind(since(7 * 24 * 3600 * 1000)).first(),
          env.DB.prepare(
            'SELECT COUNT(*) AS n FROM subscriptions WHERE last_active_at >= ?')
            .bind(since(30 * 24 * 3600 * 1000)).first(),
          env.DB.prepare(
            `SELECT rhythm_mode, rhythm_count, COUNT(*) AS n
               FROM subscriptions GROUP BY rhythm_mode, rhythm_count
              ORDER BY n DESC`).all(),
          getFeatures(env),
          getSetting(env, 'announcement', null),
          getSetting(env, 'lastPushReceipt', null)
        ]);
      return json(request, 200, {
        totalSubscriptions: total.n,
        activeToday: today.n,       // rolling last 24 hours
        active7d: week.n,
        active30d: month.n,
        rhythmDistribution: (rhythms.results || []).map(r => ({
          mode: r.rhythm_mode, count: r.rhythm_count, phones: r.n
        })),
        features, announcement, lastPushReceipt,
        licensedBible: licensedBibleStatus(env),
        pushConfigured: vapidConfigured(env)
      });
    }
    if (method === 'POST' &&
        ['/admin/announcement', '/admin/settings', '/admin/test-push']
          .includes(path)) {
      const { body, error, status } = await readJsonBody(request);
      if (error) return json(request, status, { error });

      if (path === '/admin/settings') {
        const incoming = body.features || {};
        const clean = {};
        for (const key of Object.keys(FEATURE_DEFAULTS)) {
          if (typeof incoming[key] === 'boolean') clean[key] = incoming[key];
        }
        const features = { ...(await getFeatures(env)), ...clean };
        await setSetting(env, 'features', features);
        return json(request, 200, { ok: true, features });
      }

      if (path === '/admin/announcement') {
        const text = String(body.text || '').trim().slice(0, 240);
        const announcement = text
          ? { text, updatedAt: new Date().toISOString() } : null;
        await setSetting(env, 'announcement', announcement);
        let push = null;
        if (text && body.sendPush === true) {
          push = await broadcastPush(env, {
            title: 'TYJA', body: text, url: './', tag: 'tyja-announcement'
          }, fetchImpl);
        }
        return json(request, 200, { ok: true, announcement, push });
      }

      // /admin/test-push — default single phone; "all" needs explicit confirm.
      if (!vapidConfigured(env)) {
        return json(request, 503, { error: 'push not configured yet' });
      }
      const payload = { type: 'test', slot: new Date().getUTCHours(),
                        date: new Date().toISOString().slice(0, 10) };
      if (body.all === true) {
        if (body.confirm !== 'SEND_TO_ALL') {
          return json(request, 400, {
            error: 'sending to all requires confirm: "SEND_TO_ALL"' });
        }
        const result = await broadcastPush(env, payload, fetchImpl);
        return json(request, 200, { ok: true, ...result });
      }
      if (!body.subscriptionId) {
        return json(request, 400, {
          error: 'subscriptionId required (or all:true with confirm)' });
      }
      const sub = await env.DB.prepare(
        'SELECT * FROM subscriptions WHERE id = ?')
        .bind(String(body.subscriptionId)).first();
      if (!sub) return json(request, 404, { error: 'subscription not found' });
      const result = await sendAndPrune(env, sub, payload, fetchImpl);
      return json(request, 200, { ok: result.ok, status: result.status });
    }
    return json(request, 404, { error: 'unknown admin route' });
  }

  return json(request, 404, { error: 'not found' });
}

/* Send to one subscription; delete it if the push service says it's gone. */
async function sendAndPrune(env, sub, payload, fetchImpl) {
  try {
    const result = await sendPush(sub, payload, env, fetchImpl);
    if (result.gone) {
      await env.DB.prepare('DELETE FROM subscriptions WHERE id = ?')
        .bind(sub.id).run();
    }
    return result;
  } catch (e) {
    return { status: 0, ok: false, gone: false, error: String(e && e.message || e) };
  }
}

/* Broadcast with the same per-run cap as the cron (free-plan honesty). */
async function broadcastPush(env, payload, fetchImpl) {
  const cap = Math.max(1, parseInt(env.MAX_SENDS_PER_RUN || '40', 10) || 40);
  const rows = await env.DB.prepare(
    'SELECT * FROM subscriptions ORDER BY created_at LIMIT ?')
    .bind(cap + 1).all();
  const subs = rows.results || [];
  const batch = subs.slice(0, cap);
  let sent = 0, failed = 0, pruned = 0;
  for (let i = 0; i < batch.length; i += 10) {
    const results = await Promise.all(batch.slice(i, i + 10)
      .map(sub => sendAndPrune(env, sub, payload, fetchImpl)));
    for (const r of results) {
      if (r.ok) sent++; else failed++;
      if (r.gone) pruned++;
    }
  }
  return { sent, failed, pruned, capped: subs.length > cap, cap };
}

/* ------------------------------ cron sender ------------------------------ */
export async function runScheduled(env, now, fetchImpl) {
  now = now || new Date();
  const summary = { due: 0, sent: 0, failed: 0, pruned: 0, skippedDuplicate: 0,
                    capped: false };
  if (!vapidConfigured(env)) return { ...summary, configured: false };
  const features = await getFeatures(env);
  const rows = await env.DB.prepare(
    'SELECT * FROM subscriptions ORDER BY created_at LIMIT 5000').all();
  const jobs = [];
  for (const sub of rows.results || []) {
    for (const payload of duePushes(sub, now, features)) {
      jobs.push({ sub, payload,
                  key: `${payload.type}:${payload.date}:${payload.slot}` });
    }
  }
  summary.due = jobs.length;
  const cap = Math.max(1, parseInt(env.MAX_SENDS_PER_RUN || '40', 10) || 40);
  const batch = jobs.slice(0, cap);
  summary.capped = jobs.length > cap;

  for (let i = 0; i < batch.length; i += 10) {
    await Promise.all(batch.slice(i, i + 10).map(async job => {
      const seen = await env.DB.prepare(
        'SELECT 1 AS x FROM sent_pushes WHERE subscription_id = ? AND push_key = ?')
        .bind(job.sub.id, job.key).first();
      if (seen) { summary.skippedDuplicate++; return; }
      const result = await sendAndPrune(env, job.sub, job.payload, fetchImpl);
      if (result.ok) {
        summary.sent++;
        await env.DB.prepare(
          `INSERT OR IGNORE INTO sent_pushes (subscription_id, push_key, sent_at)
           VALUES (?, ?, ?)`)
          .bind(job.sub.id, job.key, now.toISOString()).run();
      } else {
        summary.failed++;
        if (result.gone) summary.pruned++;
      }
    }));
  }
  // Prune dedupe rows older than 8 days.
  await env.DB.prepare('DELETE FROM sent_pushes WHERE sent_at < ?')
    .bind(new Date(now.getTime() - 8 * 24 * 3600 * 1000).toISOString()).run();
  return { ...summary, configured: true };
}

export default {
  fetch: (request, env) => handleRequest(request, env),
  scheduled: (event, env, ctx) => {
    ctx.waitUntil(runScheduled(env, new Date(event.scheduledTime || Date.now())));
  }
};
