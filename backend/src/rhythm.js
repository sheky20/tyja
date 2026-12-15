/* Rhythm + timezone logic for the TYJA push sender.
   Slot logic mirrors index.html / sw.js EXACTLY (keep in sync):
   N/day spreads evenly across 24h on the hour anchored 7am;
   N/week spreads Mon-Sun, remainder to earliest days. */

export function normalizeRhythm(r) {
  const mode = r && r.mode === 'week' ? 'week' : 'day';
  const max = mode === 'week' ? 168 : 24;
  let count = r && r.count != null ? Math.round(Number(r.count)) : NaN;
  if (!isFinite(count)) count = mode === 'week' ? 7 : 24;
  return { mode, count: Math.min(max, Math.max(1, count)) };
}

export function slotsForCount(n) {
  n = Math.min(24, Math.max(1, Math.round(n) || 1));
  const slots = [];
  for (let i = 0; i < n; i++) slots.push((7 + Math.floor(i * 24 / n)) % 24);
  return slots.sort((a, b) => a - b);
}

export function weekDayCounts(count) {
  const base = Math.floor(count / 7), extra = count % 7;
  return Array.from({ length: 7 }, (_, i) => base + (i < extra ? 1 : 0)); // Mon..Sun
}

/* weekday: JS convention 0=Sunday .. 6=Saturday (user's local weekday). */
export function slotsForWeekday(rhythm, weekday) {
  rhythm = normalizeRhythm(rhythm);
  if (rhythm.mode === 'day') return slotsForCount(rhythm.count);
  const n = weekDayCounts(rhythm.count)[(weekday + 6) % 7];
  return n === 0 ? [] : slotsForCount(n);
}

const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; }
  catch (e) { return false; }
}

/* User-local calendar/clock parts for an instant, via IANA timezone.
   Handles DST and the date line through Intl. hourCycle h23 gives 0-23. */
export function localParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, weekday: 'short', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  const get = t => parts.find(p => p.type === t).value;
  const year = get('year'), month = get('month'), day = get('day');
  return {
    date: `${year}-${month}-${day}`,
    weekday: WEEKDAYS[get('weekday')],
    hour: parseInt(get('hour'), 10) % 24,
    minute: parseInt(get('minute'), 10)
  };
}

export const MORNING_HOUR = 7;   // matches app/sw morning summary
export const SUNDAY_HOUR = 19;   // Sunday evening weekly summary

/* Which content-light wake-ups are due for one subscription at `now`?
   sub: {timezone, rhythm_mode, rhythm_count} (DB row) or {timezone, rhythm}.
   features: {morningMotivation, sundaySummary} (default on).
   Returns [{type:'hourly'|'morning'|'sunday', slot, date}] — exactly the
   payload contract sw.js composeNotification() expects. Unchosen hours
   produce nothing. Note: cron runs on the UTC hour, so zones with
   :30/:45 offsets receive their slot within that local hour. */
export function duePushes(sub, now, features) {
  const rhythm = normalizeRhythm(sub.rhythm ||
    { mode: sub.rhythm_mode, count: sub.rhythm_count });
  let local;
  try { local = localParts(now, sub.timezone); }
  catch (e) { return []; }
  const due = [];
  if (slotsForWeekday(rhythm, local.weekday).includes(local.hour)) {
    due.push({ type: 'hourly', slot: local.hour, date: local.date });
  }
  if (local.hour === MORNING_HOUR &&
      (!features || features.morningMotivation !== false)) {
    due.push({ type: 'morning', slot: local.hour, date: local.date });
  }
  if (local.weekday === 0 && local.hour === SUNDAY_HOUR &&
      (!features || features.sundaySummary !== false)) {
    due.push({ type: 'sunday', slot: local.hour, date: local.date });
  }
  return due;
}
