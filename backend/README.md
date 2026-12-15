# TYJA backend — Cloudflare Worker + D1

The small sending service behind TYJA's closed-phone reminders, admin
counts, announcements/feature switches, and licensed Amplified/The
Message verses. Plain JavaScript, no build step, no npm dependencies.

**Status (15 Dec 2026): DEPLOYED and verified live.**
Worker: https://tyja-backend.sabibyshekinahavagah.workers.dev (hourly cron `0 * * * *`, D1 database `tyja`).
Verified: `/vapid-public-key`, `/announcement`, admin stats 401 without
token / 200 with token, subscribe→unsubscribe round-trip leaving zero
rows. Remaining: Shekinah's real-phone test (turn on closed-phone
reminders, admin test-push) and the API.Bible Starter key for AMP/MSG.

## Architecture

```
Phone (TYJA PWA) ──subscribe/heartbeat──▶ Worker ──▶ D1 (anonymous rows)
Phone ◀── wake-up push {type,slot,date} ── Worker ◀── hourly Cron (UTC)
Phone service worker composes the words locally from IndexedDB.
Admin (admin.html) ──Bearer ADMIN_TOKEN──▶ Worker /admin/*
Go Deeper AMP/MSG ──▶ Worker /bible/* ──API_BIBLE_KEY──▶ API.Bible
```

- `src/worker.js` — HTTP API, admin, Bible proxy, cron sender.
- `src/rhythm.js` — rhythm slot logic (mirrors the app exactly) +
  IANA-timezone local-time matching (DST/date-line via `Intl`).
- `src/push.js` — Web Push from scratch: VAPID ES256 JWT (RFC 8292) +
  aes128gcm payload encryption (RFC 8291/8188), WebCrypto only.
- `schema.sql` — D1 tables. `test/backend.test.mjs` — Node tests
  (`node --test test/backend.test.mjs`): slot/timezone matching
  (Lagos, New York DST both ways, Auckland date line), VAPID signature,
  aes128gcm encrypt→decrypt round-trip against a receiver implementation,
  API routes with mocked D1, cron send/dedupe/prune.
- `scripts/generate-vapid.mjs` — one-time VAPID keypair generator.

### Privacy (locked)

D1 holds **only**: anonymous push subscription (endpoint + keys),
timezone, rhythm choice, created/last-active timestamps, admin
settings/announcement, and a dedupe log of wake-ups sent. **No names,
thanksgivings, rants, progress or tap history — ever.** Wake-up payloads
are content-light `{type, slot, date}`; the phone's service worker reads
its IndexedDB mirror and composes "Thank you, Jesus for …", the morning
"Well done {name}…" and the Sunday summary locally. Shekinah's admin
shows only how many people actively use TYJA (rolling 24h/7d/30d from
heartbeats), rhythm distribution, switches and announcements.

### When wake-ups send

Cron runs hourly on the UTC hour. For each subscription the Worker
computes the user's local date/weekday/hour from their IANA timezone and
sends only if that hour is one of their chosen rhythm slots
(N/day spread anchored 7am; N/week Mon–Sun, remainder earliest days —
identical logic to the app), plus the 7:00am morning summary and Sunday
19:00 weekly summary (both switchable in admin). Unchosen hours send
nothing. Zones with :30/:45 offsets get their slot within that local
hour. A `sent_pushes` dedupe table stops a repeated autumn-DST hour or
retried cron from double-notifying. Dead subscriptions (push service
404/410) are deleted automatically.

### API

CORS: `https://tyja.vercel.app`, `https://sheky20.github.io`, localhost.
Basic per-IP rate limits and an 8 KB body cap on writes.

| Route | Auth | Purpose |
|---|---|---|
| `GET /` | — | health + configured flags |
| `GET /vapid-public-key` | — | PushManager applicationServerKey |
| `POST /subscribe` | — | upsert `{subscription, timezone, rhythm}` → `{id}` |
| `POST /unsubscribe` | — | delete by endpoint |
| `POST /heartbeat` | — | last-active + timezone/rhythm refresh |
| `GET /announcement` | — | announcement + feature switches + licensed status |
| `GET /bible/:version/:reference` | — | AMP/MSG/KJV via API.Bible, e.g. `/bible/AMP/JHN.3.16`; clean `503 {error:"licensed versions not configured yet"}` until key set |
| `GET /admin/stats` | Bearer | totals, active 24h/7d/30d, rhythm distribution, switches |
| `POST /admin/settings` | Bearer | feature switches |
| `POST /admin/announcement` | Bearer | save/clear announcement; optional `sendPush:true` |
| `POST /admin/test-push` | Bearer | `{subscriptionId}` single phone (default), or `{all:true, confirm:"SEND_TO_ALL"}` |

## Free-tier honesty

Cloudflare Workers Free: 100k requests/day, Cron Triggers included,
50 subrequests per invocation — so one cron run can wake roughly
**40–45 phones** (capped by `MAX_SENDS_PER_RUN=40` in `wrangler.toml`).
Phones beyond the cap in the same hour wait (their slot is missed, not
queued) until batching/queues or the $5/month Workers Paid plan. D1 free
limits (5M rows read / 100k written per day) are far above TYJA's needs
at this scale. API.Bible Starter: 5,000 calls/month — licensed verses
load on tap only (cross-reference snippets stay tap-to-read) and cache
on-phone for 14 days to respect that allowance.

## Deploy steps (done 15 Dec 2026; kept for redeploy/rotation)

```bash
cd tyja-app/backend
npx wrangler login                      # Shekinah's Cloudflare account
npx wrangler d1 create tyja             # copy database_id into wrangler.toml
npx wrangler d1 execute tyja --remote --file=schema.sql

node scripts/generate-vapid.mjs         # public -> wrangler.toml [vars]
                                        # VAPID_SUBJECT -> mailto: contact
npx wrangler secret put VAPID_PRIVATE_KEY
npx wrangler secret put ADMIN_TOKEN     # long random string; Shekinah keeps it
# Optional, after API.Bible account (below):
npx wrangler secret put API_BIBLE_KEY

npx wrangler deploy                     # prints https://tyja-backend.<account>.workers.dev
```

Then set `TYJA_BACKEND_URL` to that URL in **both** `../index.html` and
`../admin.html`, push to GitHub (Vercel + Pages redeploy), open TYJA on a
real phone, turn on closed-phone reminders, and use admin test-push to
prove a closed-app pop-up arrives. **Secrets never go in this repo:**
`VAPID_PRIVATE_KEY`, `ADMIN_TOKEN`, `API_BIBLE_KEY` are Worker secrets;
only the VAPID *public* key and subject live in `wrangler.toml`.

## API.Bible licensing steps (Amplified + The Message)

AMP and MSG are copyrighted — never scraped or embedded. Licensed route:

1. Shekinah creates a free API.Bible account (api.bible) — Starter plan:
   non-commercial (TYJA is free ministry), up to 3 licensed Bibles,
   5,000 calls/month.
2. In the dashboard, add **Amplified Bible (AMP)** and **The Message
   (MSG)** to the plan (KJV optional third), accept the licence terms.
3. Copy the API key into the Worker secret: `wrangler secret put API_BIBLE_KEY`.
   The key never reaches the app or this public repo; the Worker proxy
   discovers the correct Bible IDs from `/bibles` by abbreviation
   (override with `API_BIBLE_AMP_ID` etc. vars if ever needed).
4. Attribution + FUMS are already wired: the proxy returns the
   translation copyright notice, the app displays it under licensed
   verses with an api.bible credit, and each display reports its FUMS
   token. Cached licensed text refreshes within 14 days (terms: ≤30).
5. Verify terms again at sign-up (Starter is non-commercial only — no
   ads/fees/upsells in TYJA) and keep the visible api.bible citation.

Until the key exists, `/bible/*` returns the clean 503 and AMP/MSG stay
disabled in the app as "coming with licensed access" — the app
feature-detects via `GET /announcement` and enables them automatically
once configured.

## Risks / verify at deploy

- Push crypto is implemented from the RFCs and round-trip tested in
  Node, but the first real proof is a closed-app pop-up on Shekinah's
  phone (Android Chrome + iPhone home-screen install, iOS 16.4+).
  Push services vary in error behaviour; 404/410 pruning is handled,
  other failures are counted and retried next slot, not queued.
- VAPID key rotation invalidates existing subscriptions — generate once,
  keep the private key safe.
- `ADMIN_TOKEN` is a single shared secret (fine for one admin); anyone
  with it controls announcements/switches/test pushes. Keep it private,
  rotate by setting a new secret.
- Rate limiting is per-isolate/basic; Cloudflare dashboard rules can
  harden later if abuse appears.
