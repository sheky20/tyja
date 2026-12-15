# TYJA — Thank You Jesus App

**Live app:** https://sheky20.github.io/tyja/
**Created by:** Shekinah Avagah · © 2026 Shekinah Avagah. All rights reserved.
TYJA is the intellectual property of Shekinah Avagah.

A simple web app (PWA) people save to their phone home screen. No Play Store,
no accounts, free forever as ministry. At the rhythm each user chooses —
how many times a day or a week (default: every hour, 24 times a day) — in
the user's own timezone, it says: **"Thank you, Jesus"** — or, in personal
mode, "Thank you, Jesus for …" with one of the user's own thanksgivings (up
to 12, rotating). Tapping the pop-up opens a full-screen
"Jesus Loves You, {name}"; one tap on the cross plays a clapping celebration.
TYJA also gives a daily thanksgiving Psalm, tap-counted streaks with morning
and Sunday encouragement, and a private voice-to-text "Rant to Jesus" journal
that later asks, "Has Jesus settled it?"

## Files

- `index.html` — the whole app (screens, styling, logic). No build step,
  no external libraries, works offline once loaded.
- `manifest.webmanifest` — lets phones install TYJA to the home screen.
- `admin.html` — Shekinah's admin page **preview** (active-user counts,
  feature switches, announcement box). Not live, not protected, no real
  numbers yet — see "Privacy & admin (v3)" below.
- `sw.js` — service worker: offline app shell, notification taps, and the
  receiving end for future Web Push (composes notification words on the
  phone from IndexedDB — see below).
- `icons/icon-192.png`, `icons/icon-512.png` — white/black cross icons with one subtle baby-pink line (PNG + SVG).

Everything a user types (first name, up to 12 thanksgivings, mode, rhythm
choice, tap history, rant notes and testimonies) is stored only on their
own phone in `localStorage` (with a small IndexedDB mirror for
notifications, below). Nothing personal leaves the phone. Pop-ups appear
at the user's chosen rhythm, but what TYJA counts is the user's **taps** —
each tap is them saying "Thank you, Jesus". That is the whole point.

## What works in this prototype

- First-open onboarding asking for a first name, then the rhythm choice (both skippable; skipping rhythm = every hour).
- Home screen: big "Thank you, Jesus", live countdown to the next chosen
  pop-up, rhythm card (change anytime), Generic / My thanksgivings switch
  with a preview of the next words.
- My thanksgivings: 12 lines, saved on the phone; blanks are skipped.
- Daily prompt: first open each new day gently asks the user to update their
  list or keep it. Nothing is wiped without them choosing.
- "Turn on pop-ups" button with plain-language permission guidance,
  including iPhone "Add to Home Screen first" (iOS 16.4+).
- "Send me a test pop-up now" button — fires a real notification if permission
  is granted, otherwise an honest in-app preview.
- **While the app is open**, a real notification fires at each chosen
  rhythm time, with a gentle chime and vibration, rotating through the
  thanksgivings.
- Tapping a notification opens the full-screen "Jesus Loves You, {name}"
  screen; one tap on the cross ("Tap the cross — Amen") plays a short
  clapping celebration, then returns home.
- Installable to the home screen; opens offline after first load.

## New in v2 (12 Dec 2026)

- **Daily thanksgiving Psalm.** One verse a day on Home, rotating through
  34 thanksgiving/praise verses (Psalm 136:1 and 136:26 included, as
  Shekinah asked). Only thanksgiving and praise — no war, enemies, lament
  or prayer-for-help verses. The verse is chosen by the date, so everyone
  worldwide sees the same verse on the same local date, cycling through
  the list. Text is the **World English Bible (WEB)**, which is public
  domain; wording was verified against the WEB Psalms text (eBible.org /
  Project Gutenberg #8246). The translation is credited on Home and in
  the footer.
- **Streaks and progress, tracked by tapping.** Tapping an hourly pop-up
  registers that hour's thank-you, once per hour slot (the notification
  carries its slot/date, so a late tap still counts for the right hour,
  even after midnight). Test pop-ups are marked as tests and never count.
  Home shows a progress bar ("You have thanked Jesus X of 24 times
  today"), the current streak, and a last-7-days bar view. A day counts
  toward the streak with **at least one** tapped thank-you — gentle, no
  forcing, no shame; a full 24 is celebrated specially.
- **Morning motivation.** On first open of a new day, a card says e.g.
  "Well done, Shekinah. You thanked Jesus 24 times yesterday. Jesus is
  proud of you." (singular/plural handled; a zero day gets a gentle fresh
  start message, never shame; no name = no name, gracefully). While TYJA
  is open at 7:00am it also arrives as a notification.
- **Sunday weekly summary.** On Sundays, a card totals the week's
  (Monday–Sunday) tapped thank-yous: "Well done, {name}. You thanked
  Jesus {n} times this week. Jesus is proud of you."
- **Rant to Jesus (voice-to-text side notes).** A third tab where users
  talk about whatever happened that day; speech becomes editable text
  (Web Speech API where the phone/browser offers it), then saves with
  date/time. Typing always works; where voice-to-text is unavailable
  (common on iPhones) the app says so plainly and points to typing or the
  keyboard microphone. No audio files are stored — words only. Notes are
  grouped by day, can be deleted, and the UI states clearly: "Your rants
  stay on your phone. Nobody else can read them."
- **"Has Jesus settled it?" follow-up.** For the oldest unsettled rant
  from a previous day, TYJA gently asks at most once a day. "Yes" asks
  "How did He settle it?" and saves the testimony with the note, marked
  🩷 Settled. "Not yet" leaves it and asks again another day.

## Design v8 + rhythm choice + Go Deeper (15 Dec 2026, local — awaiting Shekinah's approval)

Shekinah installed TYJA, found the feel "too plain, not encouraging", then
rejected a bold neo-brutalist redo ("too old") and pointed to **Coterie**
(coterie.ampliqhq.com, which she loves) with **Cloudde**
(connect.thecloudde.com) seasoning. v7 (Coterie-led cream/baby-pink) was
"closer but too feminine". **v8 (current, local, awaiting her approval)**
is her final direction: **white and black, baby pink only subtle** —
something men can use too — keeping Coterie's clean premium structure:

- White base, black text and primary pill buttons, hairline grey borders,
  soft neutral shadows, large rounded cards, generous whitespace. No
  cream wash, no pink gradients washing cards, no pink glow fields.
- Baby pink only as small accents: the thin sunrise line in the logo, a
  dot on the hero card / rhythm pill / Psalm label, the tip of the black
  progress ring, today's outline in the week strip, chip dots, and a
  faint ring around the white cross disc in the dark celebration.
- Stronger, cleaner typography: confident modern system sans (Inter if
  already on the phone — no webfont download, fast/offline), sentence
  case, tighter headlines. Serif italic is reserved for Scripture itself
  (daily Psalm, Go Deeper verse), not greetings or headlines.
- Home is a Coterie-style dashboard: greeting by name, white hero
  ("Thank you, Jesus.") with the next pop-up countdown in a black pill,
  Today/This-week card — black progress ring with baby-pink tip (x of
  goal) with count-up number, streak, week strip (filled black check =
  thanked that day, dashed circle = not yet, today outlined in baby
  pink) — then the rhythm card, today's Psalm as a clean white card with
  serif verse + "Go deeper into this verse" pill, and thanksgivings as
  clean tappable chips.
- Cloudde seasoning: onboarding is a calm premium gate (logo mark,
  focused single column: name, then rhythm) that morphs (blur/scale)
  into the app; "Jesus Loves You" is the one dark moment — black, white
  cross disc with a subtle baby-pink ring, clapping celebration.
- Gentle staggered fade-rise on load/tab change; respects
  `prefers-reduced-motion`; no constant ambient animation (cheap phones).
- Minimal logo/icon: strong black cross on white with one subtle
  baby-pink sunrise line (`icons/icon.svg`, `icon-192.png`,
  `icon-512.png`). Four tabs (Home / Thanks / Go Deeper / Rant) in a
  floating pill tab bar with a black active pill. Admin preview
  restyled to match. Manifest theme white. Service-worker cache
  `tyja-v8`.
- All existing features and privacy rules unchanged, including
  "nobody can read them, not even the admins" and the
  © Shekinah Avagah footer.

### Choose your rhythm — how many times a day or a week

Shekinah, 15 Dec 2026: users choose how many times they want to say
"Thank you, Jesus" in a day or in a week. Chosen in onboarding after the
name (skippable — default every hour, 24/day, so existing users see no
change) and changeable anytime from the Home rhythm card. The rhythm
drives both the pop-up schedule and the progress goal.

- **Per day:** chips 3× / 6× (every 4 hours) / 12× (every 2 hours) /
  24× (every hour), plus a custom number 1–24.
- **Per week:** chips 7× (once a day) / 14× (twice a day) / 21×
  (3 times a day) / 42× (6 times a day), plus a custom number 1–168.
- **Slot logic (deterministic, documented in code):** N pop-ups in a day
  spread evenly across 24 hours on the hour, anchored at 7:00am —
  24 = every hour 00:00–23:00; 12 = every 2 hours; 6 = 7am, 11am, 3pm,
  7pm, 11pm, 3am; 3 = 7am, 3pm, 11pm; 2 = 7am, 7pm; 1 = 7am. Custom N
  uses the same even spread. Per-week N spreads across Monday–Sunday as
  evenly as possible: every day gets floor(N/7) and the remainder goes
  one extra to the earliest days (Mon first) — 7 = 1/day, 21 = 3/day,
  10 = Mon–Wed 2/day + Thu–Sun 1/day, summing to exactly N. Each day's
  slots then follow the per-day spread.
- **Progress adapts:** ring/bar/copy show "x of N today" (per day) or
  "x of N this week" Mon–Sun (per week); countdown points at the next
  chosen time; morning message reports "x of N yesterday" (per week:
  yesterday's planned count plus week-so-far of N); Sunday summary
  reports "x of N this week" (per-day users: N = daily goal × 7).
  Reaching the goal is celebrated. Streak rule unchanged (a day counts
  with ≥1 tap); test pop-ups never count.
- The rhythm setting is stored in `localStorage` and the IndexedDB
  mirror; `sw.js` respects it (a wake-up for an unchosen hour shows
  nothing, summaries use the goal wording). The future push sender
  reads the same setting per subscription and only wakes phones at
  chosen times.

### Go Deeper — Bible verse explorer

Type a reference (John 3:16, Psalm 136:1, Romans 8:28, 1 John 4:19,
chapter-only also works) or tap today's Psalm. TYJA shows the verse,
then the top correlated/cross-reference verses — each tappable to
explore next, with a back trail.

- **Versions now (five, public domain, fetched live):** BSB, WEB, KJV,
  ASV, BBE via the Free Use Bible API (bible.helloao.org). Opened
  chapters/cross-references are cached on the phone (localStorage,
  bounded) so they work offline afterwards; first open needs internet,
  and the app says so plainly if it cannot reach the library. The daily
  Psalm on Home is built in and always works offline.
- **Cross-references:** OpenBible.info Bible Cross References dataset,
  CC BY 4.0, via the same API; credited in the Go Deeper view.
- **Amplified (AMP) and The Message (MSG):** copyrighted/licensed —
  shown in the version switcher as disabled "coming with licensed
  access". They must never be scraped or embedded. Licensed route:
  API.Bible free Starter (non-commercial, up to 3 licensed Bibles
  including AMP + MSG, 5,000 calls/month, attribution + FUMS required),
  with the API key held behind the future backend proxy — never in this
  public repository or the client app.

### Notifications — unchanged honesty

No notifications arrived on Shekinah's phone after installing because
the **closed-app push sender backend is not built yet**. This redesign
does not fix that and does not pretend to: rhythm pop-ups still fire
while TYJA is open; closed-app pop-ups, morning/Sunday summary
notifications and real admin counts all wait for the approved free
push-sender backend (anonymous subscription + timezone + last-active
only; personal words composed on the phone).

## Privacy & admin (v3, 12 Dec 2026)

Shekinah's clarification, now built into the design:

- **Rants and progress live only on the user's phone.** So do their name
  and thanksgivings. None of it needs to be stored on a server, ever.
- **From the backend, the only thing Shekinah sees is how many people are
  actively using TYJA.** No names, no thanksgivings, no rants, no streaks.
- **Counting means taps.** Pop-ups appear at the chosen rhythm; the number that
  counts — progress bar, streaks, morning/Sunday summaries — is how many
  times the user tapped. Tapping is them saying "Thank you, Jesus".
  The app's progress card says this in plain words.

### How closed-app pop-ups stay private (wake-up push + IndexedDB)

Personal mode used to imply the server would need everyone's
thanksgivings to write "Thank you, Jesus for …". It doesn't:

1. The app mirrors the few things a notification needs — name, mode,
   thanksgivings, rotation index, rhythm choice, daily tap counts — from `localStorage`
   into **IndexedDB** on the phone, on every change and every open.
   (Service workers can read IndexedDB but not `localStorage`. Rants are
   deliberately not mirrored; notifications never need them.)
2. The future push sender sends a **content-light "wake up" push** only:
   `{type: 'hourly' | 'morning' | 'sunday', slot, date}` — no personal
   text at all.
3. The service worker (`sw.js`) reads the IndexedDB mirror and composes
   the notification **on the phone**: "Thank you, Jesus for …" rotating
   through the user's own list, the morning "Well done {name}. You
   thanked Jesus N times yesterday. Jesus is proud of you.", and the
   Sunday weekly summary — all from data that never left the device.
   If the mirror is empty/unavailable it falls back to generic
   "Thank you, Jesus". The notification URL carries slot/date so the
   tap counts for the right hour.

So the backend only ever holds, per phone: an **anonymous push
subscription**, the **timezone** (to send on their local hour), and a
**last-active timestamp**. That is enough to send pop-ups worldwide and
to count active users — and nothing more.

**"Active" definition:** a person counts as active in a period (today /
this week / this month) if they opened TYJA or tapped an hourly pop-up
during that period, counted anonymously from subscription + last-active.
"Total phones with pop-ups on" is the count of live subscriptions.

### Admin page plan (`admin.html` preview)

Shekinah gets an admin page showing exactly those anonymous counts —
Active today / this week / this month, Total phones with pop-ups on —
plus feature switches (Daily Psalm, Rant to Jesus, Choose your rhythm,
Streaks, Morning motivation, Sunday summary) and an announcement
message box.

The `admin.html` in this folder is a **preview only**: placeholder dashes
instead of numbers (no invented counts), toggles that save only on the
device viewing it, and a clear "not live yet / not protected" banner.
Real counts, real switches and sending announcements need the hosted
backend behind Shekinah's private admin login. The admin page is for
switching features and announcing — adding a brand-new feature still
means Marigold builds and deploys it, after which it can appear there
as a switch.

## Honest limits (important)

- **Pop-ups when the app is fully closed do not work yet.** A static website
  cannot wake a closed phone app by itself. This needs **Web Push**:
  a small free server/scheduler that, every hour, sends a push to each user
  whose chosen rhythm includes that local hour (worldwide = every
  timezone's hour). The app is
  already built to receive those pushes (`push` handler in `sw.js`); what's
  missing is the sender plus storing each phone's anonymous push
  subscription, timezone and last-active time — still no accounts or
  passwords, and **no personal text**: the sender sends a content-light
  wake-up push and the phone composes the words itself (see v3 above).
  The same sender is what would deliver the 7:00am morning summary and
  the Sunday weekly summary as real notifications when the app is
  closed; until it exists, those show as in-app cards (plus a 7:00am
  notification if TYJA happens to be open).
- No web app can force a full-screen pop-up over other apps, or override
  silent mode / Do Not Disturb. Apple and Google don't allow it. TYJA gets a
  lock-screen/notification pop-up; tapping it opens the big screen.
- Sound and vibration ultimately follow the phone's own notification
  settings. TYJA requests a vibration pattern and plays a soft chime while
  open, but iOS in particular decides sound/vibration itself.
- iPhone: notifications only work if TYJA is added to the Home Screen and
  opened from there (iOS 16.4 or newer). Android works in Chrome and best
  when installed.

## Roadmap: real background pop-ups

TYJA is live on GitHub Pages at https://sheky20.github.io/tyja/ (public
repository, free hosting). The next step is a small free push-sending
service — e.g. a Cloudflare Worker with an hourly scheduled trigger —
that holds only each phone's anonymous push subscription + timezone +
rhythm choice + last-active time, and sends a content-light wake-up push
at each user's chosen local times (the phone writes the actual words —
see v3 above).
It will also power the admin active-user counts and, behind Shekinah's
private login, real feature switches and announcements. Then: test on a
real Android and a real iPhone with the app fully closed.

Until that sender exists, TYJA does not promise closed-app pop-ups —
the app UI already says this plainly.

## Trying it locally

Service workers and notifications need a secure context, so serve the folder
rather than opening the file directly:

```bash
cd tyja-app && python3 -m http.server 8000
# then open http://localhost:8000
```
