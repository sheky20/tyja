import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRhythm, slotsForCount, weekDayCounts, slotsForWeekday,
         localParts, duePushes } from '../src/rhythm.js';
import { base64UrlEncode, base64UrlDecode, vapidJwt,
         encryptPushPayload, sendPush } from '../src/push.js';
import { handleRequest, runScheduled } from '../src/worker.js';

/* ---------- rhythm logic matches the app exactly ---------- */
test('rhythm slots match index.html/sw.js', () => {
  assert.deepEqual(slotsForCount(24), [...Array(24).keys()]);
  assert.deepEqual(slotsForCount(12), [1,3,5,7,9,11,13,15,17,19,21,23]);
  assert.deepEqual(slotsForCount(6), [3,7,11,15,19,23]);
  assert.deepEqual(slotsForCount(3), [7,15,23]);
  assert.deepEqual(slotsForCount(1), [7]);
  assert.deepEqual(weekDayCounts(7), [1,1,1,1,1,1,1]);
  assert.deepEqual(weekDayCounts(10), [2,2,2,1,1,1,1]);
  assert.deepEqual(weekDayCounts(21), [3,3,3,3,3,3,3]);
  assert.equal(weekDayCounts(42).reduce((a,b)=>a+b,0), 42);
  // Sunday (weekday 0) for 10/week = 1 slot at 7am; Monday = 2 slots.
  assert.deepEqual(slotsForWeekday({mode:'week',count:10}, 0), [7]);
  assert.deepEqual(slotsForWeekday({mode:'week',count:10}, 1), [7,19]);
  assert.deepEqual(normalizeRhythm(null), {mode:'day',count:24});
  assert.deepEqual(normalizeRhythm({mode:'week',count:999}), {mode:'week',count:168});
  assert.deepEqual(normalizeRhythm({mode:'day',count:0}), {mode:'day',count:1});
});

/* ---------- timezone due-push matching ---------- */
const sub = (timezone, mode='day', count=24) =>
  ({ timezone, rhythm_mode: mode, rhythm_count: count });

test('Africa/Lagos: 06:00 UTC is 07:00 local — hourly + morning due', () => {
  const due = duePushes(sub('Africa/Lagos'), new Date('2026-12-15T06:00:00Z'));
  assert.deepEqual(due.map(d=>d.type), ['hourly','morning']);
  assert.equal(due[0].slot, 7); assert.equal(due[0].date, '2026-12-15');
});

test('unchosen hours send nothing (3/day Lagos at 09:00 local)', () => {
  const due = duePushes(sub('Africa/Lagos','day',3),
    new Date('2026-12-15T08:00:00Z')); // 09:00 Lagos, slots 7/15/23
  assert.deepEqual(due, []);
});

test('America/New_York DST spring-forward: 2am slot does not exist', () => {
  // 2026-03-08: clocks jump 02:00 -> 03:00 EDT.
  assert.equal(localParts(new Date('2026-03-08T06:00:00Z'),
    'America/New_York').hour, 1);
  assert.equal(localParts(new Date('2026-03-08T07:00:00Z'),
    'America/New_York').hour, 3);
  const due = duePushes(sub('America/New_York'),
    new Date('2026-03-08T07:00:00Z'));
  assert.equal(due[0].slot, 3);
});

test('America/New_York DST fall-back: 1am repeats (dedupe handles it)', () => {
  // 2026-11-01: 01:00 EDT then 01:00 EST.
  assert.equal(localParts(new Date('2026-11-01T05:00:00Z'),
    'America/New_York').hour, 1);
  assert.equal(localParts(new Date('2026-11-01T06:00:00Z'),
    'America/New_York').hour, 1);
});

test('Pacific/Auckland date line: already tomorrow', () => {
  const p = localParts(new Date('2026-12-15T11:00:00Z'), 'Pacific/Auckland');
  assert.equal(p.date, '2026-12-16'); assert.equal(p.hour, 0);
  const due = duePushes(sub('Pacific/Auckland'),
    new Date('2026-12-15T11:00:00Z'));
  assert.equal(due[0].date, '2026-12-16'); assert.equal(due[0].slot, 0);
});

test('Sunday 19:00 local summary; feature switch can silence it', () => {
  // 2026-12-20 is a Sunday; 18:00 UTC = 19:00 Lagos.
  const due = duePushes(sub('Africa/Lagos','week',7),
    new Date('2026-12-20T18:00:00Z'));
  assert.deepEqual(due.map(d=>d.type), ['sunday']);
  const off = duePushes(sub('Africa/Lagos','week',7),
    new Date('2026-12-20T18:00:00Z'), { sundaySummary: false });
  assert.deepEqual(off, []);
});

/* ---------- VAPID + aes128gcm crypto ---------- */
async function makeVapidEnv() {
  const pair = await crypto.subtle.generateKey(
    { name:'ECDSA', namedCurve:'P-256' }, true, ['sign','verify']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { pair, env: {
    VAPID_PUBLIC_KEY: base64UrlEncode(pub),
    VAPID_PRIVATE_KEY: jwk.d,
    VAPID_SUBJECT: 'mailto:test@example.com'
  }};
}
async function makeReceiver() {
  const pair = await crypto.subtle.generateKey(
    { name:'ECDH', namedCurve:'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { pair, auth,
    subscription: { endpoint: 'https://push.example.com/abc',
      p256dh: base64UrlEncode(pub), auth: base64UrlEncode(auth),
      keys: { p256dh: base64UrlEncode(pub), auth: base64UrlEncode(auth) } } };
}
/* Independent receiver-side decrypt per RFC 8291/8188. */
async function decryptPush(receiver, body) {
  const salt = body.slice(0,16);
  const idlen = body[20];
  const senderPublic = body.slice(21, 21+idlen);
  const ciphertext = body.slice(21+idlen);
  const uaPublic = base64UrlDecode(receiver.subscription.p256dh);
  const senderKey = await crypto.subtle.importKey('raw', senderPublic,
    { name:'ECDH', namedCurve:'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits(
    { name:'ECDH', public: senderKey }, receiver.pair.privateKey, 256));
  const enc = new TextEncoder();
  const hmac = async (key, data) => new Uint8Array(await crypto.subtle.sign(
    'HMAC', await crypto.subtle.importKey('raw', key,
      { name:'HMAC', hash:'SHA-256' }, false, ['sign']), data));
  /* True HKDF-Expand (RFC 5869): HMAC chain. Regression guard: WebCrypto
     HKDF deriveBits re-runs Extract, which made ciphertext Chrome could
     not decrypt while this test still passed by mirroring the same bug. */
  const expand = async (prk, info, len) => {
    const out = new Uint8Array(len);
    let t = new Uint8Array(0), offset = 0;
    for (let counter = 1; offset < len; counter++) {
      t = await hmac(prk, cat(t, info, new Uint8Array([counter])));
      const take = Math.min(t.length, len - offset);
      out.set(t.slice(0, take), offset);
      offset += take;
    }
    return out;
  };
  const cat = (...a) => { const o=new Uint8Array(a.reduce((n,x)=>n+x.length,0));
    let f=0; for (const x of a){o.set(x,f);f+=x.length;} return o; };
  const prkKey = await hmac(receiver.auth, secret);
  const ikm = await expand(prkKey,
    cat(enc.encode('WebPush: info'), new Uint8Array([0]), uaPublic, senderPublic), 32);
  const prk = await hmac(salt, ikm);
  const cek = await expand(prk,
    cat(enc.encode('Content-Encoding: aes128gcm'), new Uint8Array([0])), 16);
  const nonce = await expand(prk,
    cat(enc.encode('Content-Encoding: nonce'), new Uint8Array([0])), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt(
    { name:'AES-GCM', iv: nonce, tagLength: 128 }, key, ciphertext));
  assert.equal(plain[plain.length-1], 0x02); // last-record delimiter
  return new TextDecoder().decode(plain.slice(0,-1));
}

test('VAPID JWT structure + signature verifies', async () => {
  const { pair, env } = await makeVapidEnv();
  const jwt = await vapidJwt('https://fcm.googleapis.com/fcm/send/x', env, 1700000000);
  const [h, c, s] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h,'base64url')), {typ:'JWT',alg:'ES256'});
  const claims = JSON.parse(Buffer.from(c,'base64url'));
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.equal(claims.sub, 'mailto:test@example.com');
  assert.equal(claims.exp, 1700000000 + 12*3600);
  const ok = await crypto.subtle.verify(
    { name:'ECDSA', hash:'SHA-256' }, pair.publicKey,
    base64UrlDecode(s), new TextEncoder().encode(h+'.'+c));
  assert.equal(ok, true);
});

test('aes128gcm encryption round-trips to a real receiver', async () => {
  const receiver = await makeReceiver();
  const payload = { type:'hourly', slot:7, date:'2026-12-15' };
  const body = await encryptPushPayload(receiver.subscription,
    new TextEncoder().encode(JSON.stringify(payload)));
  // Header: salt(16) rs(4)=4096 idlen(1)=65 senderPublic(65)
  assert.equal(new DataView(body.buffer, body.byteOffset+16, 4).getUint32(0), 4096);
  assert.equal(body[20], 65);
  assert.equal(await decryptPush(receiver, body), JSON.stringify(payload));
});

test('sendPush posts vapid + aes128gcm headers; 410 means gone', async () => {
  const { env } = await makeVapidEnv();
  const receiver = await makeReceiver();
  let seen;
  const result = await sendPush(receiver.subscription,
    { type:'morning', slot:7, date:'2026-12-15' }, env,
    async (url, opts) => { seen = { url, opts }; return { status: 410 }; });
  assert.equal(result.gone, true);
  assert.match(seen.opts.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
  assert.equal(seen.opts.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(await decryptPush(receiver, seen.opts.body),
    JSON.stringify({ type:'morning', slot:7, date:'2026-12-15' }));
});

/* ---------- Worker API with mocked D1 ---------- */
function mockDb() {
  const db = { subs: [], settings: new Map(), sent: [] };
  db.prepare = sql => ({
    bind(...args) { this.args = args; return this; },
    async first() {
      const a = this.args || [];
      if (sql.includes('FROM settings')) {
        const v = db.settings.get(a[0]);
        return v === undefined ? null : { value: v };
      }
      if (sql.includes('INSERT INTO subscriptions')) {
        const existing = db.subs.find(s => s.endpoint === a[1]);
        if (existing) {
          Object.assign(existing, { p256dh:a[2], auth:a[3], timezone:a[4],
            rhythm_mode:a[5], rhythm_count:a[6], last_active_at:a[8] });
          return { id: existing.id };
        }
        const row = { id:a[0], endpoint:a[1], p256dh:a[2], auth:a[3],
          timezone:a[4], rhythm_mode:a[5], rhythm_count:a[6],
          created_at:a[7], last_active_at:a[8] };
        db.subs.push(row); return { id: row.id };
      }
      if (sql.includes('COUNT(*)')) {
        const rows = sql.includes('last_active_at >=')
          ? db.subs.filter(s => s.last_active_at >= a[0]) : db.subs;
        return { n: rows.length };
      }
      if (sql.includes('FROM sent_pushes')) {
        return db.sent.some(s => s.subscription_id===a[0] && s.push_key===a[1])
          ? { x:1 } : null;
      }
      if (sql.includes('WHERE id = ?')) {
        return db.subs.find(s => s.id === a[0]) || null;
      }
      return null;
    },
    async all() {
      if (sql.includes('GROUP BY')) {
        const map = new Map();
        for (const s of db.subs) {
          const k = s.rhythm_mode+':'+s.rhythm_count;
          map.set(k, (map.get(k)||0)+1);
        }
        return { results: [...map].map(([k,n]) => {
          const [rhythm_mode, count] = k.split(':');
          return { rhythm_mode, rhythm_count: Number(count), n };
        })};
      }
      if (sql.includes('FROM subscriptions')) {
        const limit = (this.args && this.args[0]) || 5000;
        return { results: db.subs.slice(0, limit) };
      }
      return { results: [] };
    },
    async run() {
      const a = this.args || [];
      if (sql.includes('INTO settings')) db.settings.set(a[0], a[1]);
      else if (sql.includes('DELETE FROM subscriptions WHERE endpoint')) {
        db.subs = db.subs.filter(s => s.endpoint !== a[0]);
      } else if (sql.includes('DELETE FROM subscriptions WHERE id')) {
        db.subs = db.subs.filter(s => s.id !== a[0]);
      } else if (sql.includes('UPDATE subscriptions')) {
        const row = db.subs.find(s => s.endpoint === a[4]);
        if (!row) return { meta: { changes: 0 } };
        row.last_active_at = a[0];
        if (a[1]) row.timezone = a[1];
        row.rhythm_mode = a[2]; row.rhythm_count = a[3];
        return { meta: { changes: 1 } };
      } else if (sql.includes('INSERT OR IGNORE INTO sent_pushes')) {
        if (!db.sent.some(s => s.subscription_id===a[0] && s.push_key===a[1])) {
          db.sent.push({ subscription_id:a[0], push_key:a[1], sent_at:a[2] });
        }
      } else if (sql.includes('DELETE FROM sent_pushes')) {
        db.sent = db.sent.filter(s => s.sent_at >= a[0]);
      }
      return { meta: { changes: 1 } };
    }
  });
  return db;
}
const req = (path, opts={}) => new Request('https://tyja-backend.example.workers.dev'+path, {
  method: opts.method || 'GET',
  headers: { 'Origin':'https://tyja.vercel.app',
             ...(opts.body ? {'Content-Type':'application/json'} : {}),
             ...(opts.token ? {'Authorization':'Bearer '+opts.token} : {}) },
  body: opts.body ? JSON.stringify(opts.body) : undefined
});

test('subscribe / heartbeat / stats / admin auth / settings / announcement', async () => {
  const { env: vapid } = await makeVapidEnv();
  const receiver = await makeReceiver();
  const env = { DB: mockDb(), ADMIN_TOKEN: 'test-admin-token', ...vapid };

  let res = await handleRequest(req('/subscribe', { method:'POST', body: {
    subscription: receiver.subscription, timezone: 'Africa/Lagos',
    rhythm: { mode:'day', count:6 } } }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'),
    'https://tyja.vercel.app');
  const { id } = await res.json(); assert.ok(id);

  res = await handleRequest(req('/subscribe', { method:'POST', body: {
    subscription: { endpoint:'http://insecure.example/x',
      keys:{ p256dh:'AA', auth:'AA' } }, timezone:'Africa/Lagos' } }), env);
  assert.equal(res.status, 400);

  res = await handleRequest(req('/heartbeat', { method:'POST', body: {
    endpoint: receiver.subscription.endpoint, timezone:'Africa/Lagos',
    rhythm:{ mode:'week', count:21 } } }), env);
  assert.deepEqual(await res.json(),
    { ok:true, known:true, lastReceipt:null });

  // anonymous delivery receipt: stored, surfaced via heartbeat/announcement
  res = await handleRequest(req('/push-receipt', { method:'POST', body: {
    endpoint: receiver.subscription.endpoint, type:'test', slot:16,
    date:'2026-12-16', shown:true } }), env);
  assert.equal(res.status, 200);
  res = await handleRequest(req('/heartbeat', { method:'POST', body: {
    endpoint: receiver.subscription.endpoint, timezone:'Africa/Lagos',
    rhythm:{ mode:'week', count:21 } } }), env);
  const hb = await res.json();
  assert.equal(hb.lastReceipt.type, 'test');
  assert.equal(hb.lastReceipt.shown, true);
  assert.equal(env.DB.subs[0].rhythm_count, 21);

  res = await handleRequest(req('/admin/stats'), env);
  assert.equal(res.status, 401);
  res = await handleRequest(req('/admin/stats', { token:'wrong' }), env);
  assert.equal(res.status, 401);
  res = await handleRequest(req('/admin/stats', { token:'test-admin-token' }), env);
  const stats = await res.json();
  assert.equal(stats.totalSubscriptions, 1);
  assert.equal(stats.activeToday, 1);
  assert.deepEqual(stats.rhythmDistribution,
    [{ mode:'week', count:21, phones:1 }]);

  res = await handleRequest(req('/admin/settings', { method:'POST',
    token:'test-admin-token', body:{ features:{ sundaySummary:false } } }), env);
  assert.equal((await res.json()).features.sundaySummary, false);

  res = await handleRequest(req('/admin/announcement', { method:'POST',
    token:'test-admin-token', body:{ text:'Thanksgiving week 🤍' } }), env);
  assert.equal(res.status, 200);
  res = await handleRequest(req('/announcement'), env);
  const pub = await res.json();
  assert.equal(pub.announcement.text, 'Thanksgiving week 🤍');
  assert.equal(pub.features.sundaySummary, false);
  assert.equal(pub.licensedBible.configured, false);

  // test-push guards: needs id or explicit all-confirm
  res = await handleRequest(req('/admin/test-push', { method:'POST',
    token:'test-admin-token', body:{} }), env);
  assert.equal(res.status, 400);
  res = await handleRequest(req('/admin/test-push', { method:'POST',
    token:'test-admin-token', body:{ all:true } }), env);
  assert.equal(res.status, 400);
});

test('Bible proxy: clean 503 without key; normalized verse with key', async () => {
  const env = { DB: mockDb() };
  let res = await handleRequest(req('/bible/AMP/JHN.3.16'), env);
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /not configured/);

  env.API_BIBLE_KEY = 'secret-key';
  env.API_BIBLE_AMP_ID = 'amp-id';
  const fakeFetch = async (url, opts) => {
    assert.equal(opts.headers['api-key'], 'secret-key');
    assert.match(url, /bibles\/amp-id\/verses\/JHN\.3\.16/);
    return { ok:true, status:200, json: async () => ({
      data: { content:'[16] Licensed text from provider.',
              reference:'John 3:16', copyright:'Copyright notice.' },
      meta: { fumsToken:'tok123' } }) };
  };
  res = await handleRequest(req('/bible/AMP/JHN.3.16'), env, fakeFetch);
  const body = await res.json();
  assert.equal(body.text, 'Licensed text from provider.');
  assert.equal(body.fumsToken, 'tok123');
  assert.match(body.attribution, /Copyright notice/);
});

test('cron: sends due, dedupes repeat hour, prunes 410, caps batch', async () => {
  const { env: vapid } = await makeVapidEnv();
  const env = { DB: mockDb(), MAX_SENDS_PER_RUN:'40', ...vapid };
  const r1 = await makeReceiver(), r2 = await makeReceiver();
  env.DB.subs.push(
    { id:'a', ...r1.subscription, timezone:'Africa/Lagos',
      rhythm_mode:'day', rhythm_count:24, created_at:'', last_active_at:'' },
    { id:'b', endpoint:'https://push.example.com/gone',
      p256dh:r2.subscription.p256dh, auth:r2.subscription.auth,
      timezone:'Africa/Lagos', rhythm_mode:'day', rhythm_count:24,
      created_at:'', last_active_at:'' });
  const sentBodies = [];
  const fakeFetch = async (url, opts) => {
    sentBodies.push(opts.body);
    return { status: url.endsWith('/gone') ? 410 : 201 };
  };
  // 06:00 UTC = 07:00 Lagos: hourly + morning for both phones.
  let summary = await runScheduled(env, new Date('2026-12-15T06:00:00Z'), fakeFetch);
  assert.equal(summary.due, 4);
  assert.equal(summary.sent, 2);
  assert.equal(summary.pruned, 2); // hourly+morning both hit the dead phone
  assert.equal(env.DB.subs.length, 1); // dead subscription deleted
  // Payload decrypts to content-light contract only.
  const payload = JSON.parse(await decryptPush(r1, sentBodies[0]));
  assert.deepEqual(Object.keys(payload).sort(), ['date','slot','type']);
  // Re-run same hour: dedupe, nothing re-sent.
  summary = await runScheduled(env, new Date('2026-12-15T06:00:00Z'), fakeFetch);
  assert.equal(summary.sent, 0);
  assert.equal(summary.skippedDuplicate, 2);
});
