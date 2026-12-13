# TYJA — Thank You Jesus App

**Live app:** https://sheky20.github.io/tyja/
**Created by:** Shekinah Avagah · © 2026 Shekinah Avagah. All rights reserved.
TYJA is the intellectual property of Shekinah Avagah.

A simple web app (PWA) people save to their phone home screen. No Play Store,
no accounts, free forever as ministry. Every hour, on the hour, 00:00–23:00 in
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
- `icons/icon-192.png`, `icons/icon-512.png` — cream & lilac heart/cross icons.

Everything a user types (first name, up to 12 thanksgivings, mode, tap
history, rant notes and testimonies) is stored only on their own phone in
`localStorage` (with a small IndexedDB mirror for notifications, below).
Nothing personal leaves the phone. Pop-ups appear 24 times a day, but
what TYJA counts is the user's **taps** — each tap is them saying
"Thank you, Jesus". That is the whole point.

## What works in this prototype

- First-open onboarding asking for a first name (skippable).
- Home screen: big "Thank you, Jesus", live countdown to the next on-the-hour
  reminder, Generic / My thanksgivings switch with a preview of the next words.
- My thanksgivings: 12 lines, saved on the phone; blanks are skipped.
- Daily prompt: first open each new day gently asks the user to update their
  list or keep it. Nothing is wiped without them choosing.
- "Turn on hourly pop-ups" button with plain-language permission guidance,
  including iPhone "Add to Home Screen first" (iOS 16.4+).
- "Send me a test pop-up now" button — fires a real notification if permission
  is granted, otherwise an honest in-app preview.
- **While the app is open**, a real notification fires at each on-the-hour
  mark, with a gentle chime and vibration, rotating through the thanksgivings.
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
  💜 Settled. "Not yet" leaves it and asks again another day.

## Privacy & admin (v3, 12 Dec 2026)

Shekinah's clarification, now built into the design:

- **Rants and progress live only on the user's phone.** So do their name
  and thanksgivings. None of it needs to be stored on a server, ever.
- **From the backend, the only thing Shekinah sees is how many people are
  actively using TYJA.** No names, no thanksgivings, no rants, no streaks.
- **Counting means taps.** Pop-ups appear 24 times a day; the number that
  counts — progress bar, streaks, morning/Sunday summaries — is how many
  times the user tapped. Tapping is them saying "Thank you, Jesus".
  The app's progress card says this in plain words.

### How closed-app pop-ups stay private (wake-up push + IndexedDB)

Personal mode used to imply the server would need everyone's
thanksgivings to write "Thank you, Jesus for …". It doesn't:

1. The app mirrors the few things a notification needs — name, mode,
   thanksgivings, rotation index, daily tap counts — from `localStorage`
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
plus feature switches (Daily Psalm, Rant to Jesus, Streaks, Morning
motivation, Sunday summary) and an announcement message box.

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
  cannot wake a closed phone app every hour by itself. This needs **Web Push**:
  a small free server/scheduler that, every hour, sends a push to each user at
  their local on-the-hour mark (worldwide = every timezone's hour). The app is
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

## Roadmap: real hourly background pop-ups

TYJA is live on GitHub Pages at https://sheky20.github.io/tyja/ (public
repository, free hosting). The next step is a small free push-sending
service — e.g. a Cloudflare Worker with an hourly scheduled trigger —
that holds only each phone's anonymous push subscription + timezone +
last-active time, and sends a content-light wake-up push at each user's
local on-the-hour (the phone writes the actual words — see v3 above).
It will also power the admin active-user counts and, behind Shekinah's
private login, real feature switches and announcements. Then: test on a
real Android and a real iPhone with the app fully closed.

Until that sender exists, TYJA does not promise closed-app hourly
pop-ups — the app UI already says this plainly.

## Trying it locally

Service workers and notifications need a secure context, so serve the folder
rather than opening the file directly:

```bash
cd tyja-app && python3 -m http.server 8000
# then open http://localhost:8000
```
