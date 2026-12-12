'use strict';
/* TYJA service worker (v3).
   Jobs: (1) cache the app shell so TYJA opens offline / from home screen,
         (2) show notifications and handle taps,
         (3) receive content-light "wake up" Web Push later and compose
             the notification ON THE PHONE from IndexedDB.

   Privacy design (Shekinah, 12 Dec 2026): name, thanksgivings, rants and
   progress live only on the user's phone. The future push sender must
   therefore send NO personal text — just {type, slot, date}. This worker
   reads the IndexedDB mirror the app maintains (service workers cannot
   read localStorage) and builds "Thank you, Jesus for …", the morning
   "Well done {name}…" and the Sunday summary locally. The backend only
   ever holds an anonymous push subscription, timezone and last-active
   time — enough to send on the user's local hour and count how many
   people actively use TYJA, never their words or progress.

   Counting: pop-ups appear 24 times a day, but what is counted is the
   user's TAPS. Each notification carries its hour slot/date in its URL
   so the tap registers for the right hour. */

const root = (typeof self !== 'undefined') ? self : globalThis;
const CACHE = 'tyja-v5';
const SHELL = [
  './',
  './index.html',
  './admin.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

/* ---------- small date/word helpers (device-local time) ---------- */
function pad(n){ return String(n).padStart(2, '0'); }
function dateKey(d){
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
function parseKey(key){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
function addDays(d, n){ const c = new Date(d); c.setDate(c.getDate() + n); return c; }
function timesWord(n){ return n + (n === 1 ? ' time' : ' times'); }
function countFor(profile, key){
  const list = profile && profile.taps && profile.taps[key];
  return Array.isArray(list) ? list.length : 0;
}

/* ---------- compose a notification locally from the phone's data ----------
   data:    {type:'hourly'|'morning'|'sunday', slot, date} from the push
            (all optional; sensible device-local defaults are used).
   profile: the IndexedDB mirror {name, mode, thanksgivings, rotation, taps}
            or null/empty — then everything falls back to generic wording.
   Returns {title, body, url, tag, nextRotation} where nextRotation is the
   rotation index to persist back to IndexedDB (null = unchanged). */
function composeNotification(data, profile){
  data = data || {};
  profile = profile || {};
  const name = (profile.name || '').trim();
  const namePrefix = name ? ', ' + name : '';
  const today = parseKey(data.date) || new Date();
  const todayStr = dateKey(today);
  const type = data.type || 'hourly';

  if (type === 'morning'){
    const n = countFor(profile, dateKey(addDays(today, -1)));
    const body = n === 0
      ? 'Good morning' + namePrefix + '. Yesterday was quiet — today is a fresh ' +
        'chance to thank Jesus. He loves you, and He is proud of you for starting again.'
      : 'Well done' + namePrefix + '. You thanked Jesus ' + timesWord(n) +
        ' yesterday.' + (n === 24 ? ' Every single hour!' : '') +
        ' Jesus is proud of you.';
    return { title: 'Well done' + namePrefix + ' 🤍', body,
             url: './', tag: 'tyja-morning', nextRotation: null };
  }

  if (type === 'sunday'){
    const monday = addDays(today, -((today.getDay() + 6) % 7));
    let total = 0;
    for (let i = 0; i < 7; i++) total += countFor(profile, dateKey(addDays(monday, i)));
    const body = total === 0
      ? 'A new week starts tomorrow' + namePrefix +
        '. Jesus loves you — let’s thank Him together this week.'
      : 'Well done' + namePrefix + '. You thanked Jesus ' + timesWord(total) +
        ' this week. Jesus is proud of you.';
    return { title: 'Your week of thanksgiving 🤍', body,
             url: './', tag: 'tyja-sunday', nextRotation: null };
  }

  /* Hourly (default): locked wording, personalised only from phone data. */
  const slot = (typeof data.slot === 'number' && data.slot >= 0 && data.slot <= 23)
    ? data.slot : new Date().getHours();
  const list = (profile.thanksgivings || [])
    .map(s => (s || '').trim()).filter(Boolean);
  let title = 'Thank you, Jesus', nextRotation = null;
  if (profile.mode === 'personal' && list.length){
    const idx = ((profile.rotation || 0) % list.length + list.length) % list.length;
    title = 'Thank you, Jesus for ' + list[idx];
    nextRotation = (idx + 1) % list.length;
  }
  return {
    title,
    body: 'Tap to say thank you 🤍',
    url: './?from=notification&slot=' + slot + '&date=' + todayStr,
    tag: 'tyja-hourly',
    nextRotation
  };
}

/* ---------- IndexedDB mirror access (same DB the app writes) ---------- */
function idbGetProfile(){
  return new Promise(resolve => {
    try{
      const open = indexedDB.open('tyja', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('kv');
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        try{
          const req = open.result.transaction('kv', 'readonly')
            .objectStore('kv').get('profile');
          req.onsuccess = () => { open.result.close(); resolve(req.result || null); };
          req.onerror = () => { open.result.close(); resolve(null); };
        }catch(e){ resolve(null); }
      };
    }catch(e){ resolve(null); }
  });
}
function idbSaveRotation(profile, nextRotation){
  return new Promise(resolve => {
    if (!profile || nextRotation === null) return resolve();
    try{
      const open = indexedDB.open('tyja', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('kv');
      open.onerror = () => resolve();
      open.onsuccess = () => {
        try{
          const updated = Object.assign({}, profile, { rotation: nextRotation });
          const tx = open.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(updated, 'profile');
          tx.oncomplete = tx.onerror = tx.onabort =
            () => { open.result.close(); resolve(); };
        }catch(e){ resolve(); }
      };
    }catch(e){ resolve(); }
  });
}

/* ---------- worker lifecycle + offline shell ---------- */
if (typeof root.addEventListener === 'function'){
  root.addEventListener('install', event => {
    event.waitUntil(
      caches.open(CACHE).then(cache => cache.addAll(SHELL))
        .then(() => root.skipWaiting())
    );
  });

  root.addEventListener('activate', event => {
    event.waitUntil(
      caches.keys()
        .then(keys => Promise.all(
          keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
        .then(() => root.clients.claim())
    );
  });

  /* Cache-first for TYJA's own files; network for anything else. */
  root.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    if (url.origin !== root.location.origin) return;
    event.respondWith(
      caches.match(event.request, { ignoreSearch: true }).then(cached =>
        cached || fetch(event.request).then(response => {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(event.request, copy));
          return response;
        }).catch(() => caches.match('./index.html'))
      )
    );
  });

  /* Tapping a pop-up opens TYJA on the "Jesus Loves You" screen, carrying
     slot/date so the app can count the TAP for the right hour. */
  root.addEventListener('notificationclick', event => {
    event.notification.close();
    const target = (event.notification.data && event.notification.data.url)
      || './?from=notification';
    event.waitUntil(
      clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
        for (const client of list){
          if ('focus' in client){
            client.navigate(new URL(target, root.registration.scope).href);
            return client.focus();
          }
        }
        return clients.openWindow(new URL(target, root.registration.scope).href);
      })
    );
  });

  /* Web Push (future sender): the payload is a content-light wake-up —
     {type:'hourly'|'morning'|'sunday', slot, date} — and the words are
     composed here from the phone's own IndexedDB mirror. If a payload
     ever carries explicit title/body (e.g. a future announcement), that
     is honoured as a fallback; a plain-text payload becomes the title. */
  root.addEventListener('push', event => {
    let data = {};
    try{ data = event.data ? event.data.json() : {}; }
    catch(e){
      const text = event.data && event.data.text();
      if (text) data = { title: text };
    }
    event.waitUntil((async () => {
      let note;
      if (data.title || data.body){
        note = {
          title: data.title || 'Thank you, Jesus',
          body: data.body || 'Tap to open TYJA',
          url: data.url || './?from=notification',
          tag: data.tag || 'tyja-hourly',
          nextRotation: null
        };
      } else {
        const profile = await idbGetProfile();
        note = composeNotification(data, profile);
        await idbSaveRotation(profile, note.nextRotation);
      }
      await root.registration.showNotification(note.title, {
        body: note.body,
        icon: 'icons/icon-192.png',
        badge: 'icons/icon-192.png',
        tag: note.tag,
        renotify: true,
        vibrate: [200, 100, 200],
        data: { url: note.url }
      });
    })());
  });
}

/* Exported only so the composition logic can be unit-checked in Node;
   service workers have no `module`, so this is inert in the browser. */
if (typeof module !== 'undefined' && module.exports){
  module.exports = { composeNotification, dateKey, countFor };
}
