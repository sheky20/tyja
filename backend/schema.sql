-- TYJA backend D1 schema.
-- Privacy (locked by Shekinah): NO names, thanksgivings, rants, progress,
-- or tap history ever reach this database. Only an anonymous push
-- subscription, timezone, rhythm choice, and last-active time — enough to
-- wake the phone at the user's chosen local times and count how many
-- people actively use TYJA. Notification words are composed on the phone.

CREATE TABLE IF NOT EXISTS subscriptions (
  id            TEXT PRIMARY KEY,
  endpoint      TEXT NOT NULL UNIQUE,
  p256dh        TEXT NOT NULL,
  auth          TEXT NOT NULL,
  timezone      TEXT NOT NULL,
  rhythm_mode   TEXT NOT NULL DEFAULT 'day' CHECK (rhythm_mode IN ('day','week')),
  rhythm_count  INTEGER NOT NULL DEFAULT 24,
  created_at    TEXT NOT NULL,
  last_active_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_last_active
  ON subscriptions (last_active_at);

-- Admin key/value: announcement + feature switches (JSON values).
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Dedupe guard: one row per wake-up actually sent, so a repeated local
-- hour (autumn DST fallback) or a retried cron never double-notifies.
-- Rows older than 8 days are pruned by the cron. Contains no personal data.
CREATE TABLE IF NOT EXISTS sent_pushes (
  subscription_id TEXT NOT NULL,
  push_key        TEXT NOT NULL,  -- e.g. hourly:2026-12-15:7
  sent_at         TEXT NOT NULL,
  PRIMARY KEY (subscription_id, push_key)
);
CREATE INDEX IF NOT EXISTS idx_sent_pushes_sent_at ON sent_pushes (sent_at);
