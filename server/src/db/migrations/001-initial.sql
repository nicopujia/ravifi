-- Schema version 1 — `architecture/02-data-model.md` § Tables.
-- Forward-only: never edit this file once it has been applied anywhere.

CREATE TABLE accounts (
  id               TEXT PRIMARY KEY,
  username         TEXT NOT NULL,              -- display form as entered
  username_lower   TEXT NOT NULL UNIQUE,       -- uniqueness + public URL match
  email            TEXT NOT NULL,
  email_lower      TEXT NOT NULL UNIQUE,
  password_hash    TEXT NOT NULL,              -- argon2id encoded string
  email_verified_at TEXT,                      -- NULL = unverified
  profile_public    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE projects (
  id             TEXT PRIMARY KEY,
  account_id     TEXT NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  start_date     TEXT NOT NULL,
  duration_days  INTEGER NOT NULL CHECK (duration_days >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE photos (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  byte_size  INTEGER NOT NULL,
  width      INTEGER NOT NULL,
  height     INTEGER NOT NULL,
  sha256     TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE snapshots (
  id                 TEXT PRIMARY KEY,
  project_id         TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  snapshot_date      TEXT NOT NULL,
  weight_kg          TEXT,
  pull_ups           INTEGER,
  push_ups           INTEGER,
  pistol_squats_left INTEGER,
  pistol_squats_right INTEGER,
  run_1km_seconds    INTEGER,
  notes_markdown     TEXT,
  photo_id           TEXT REFERENCES photos(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, snapshot_date)
);
CREATE INDEX snapshots_project_date ON snapshots(project_id, snapshot_date DESC);

CREATE TABLE sessions (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,      -- sha256 of the cookie token
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE account_tokens (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  purpose    TEXT NOT NULL CHECK (purpose IN ('email_verification','password_reset')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE push_subscriptions (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh_key TEXT NOT NULL,
  auth_key   TEXT NOT NULL,
  time_zone  TEXT NOT NULL,             -- IANA zone reported by the installation
  enabled    INTEGER NOT NULL DEFAULT 1,
  failure_count INTEGER NOT NULL DEFAULT 0,
  last_error_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE reminder_schedule (
  id              TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  milestone_day   INTEGER NOT NULL,
  target_date     TEXT NOT NULL,        -- calendar date of the milestone
  due_at          TEXT NOT NULL,        -- UTC instant of 08:00 local
  state           TEXT NOT NULL CHECK (state IN ('pending','sent','suppressed','failed')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  sent_at         TEXT,
  updated_at      TEXT NOT NULL,
  UNIQUE (subscription_id, milestone_day)
);
CREATE INDEX reminder_schedule_due ON reminder_schedule(state, due_at);

CREATE TABLE import_stagings (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('csv','zip')),
  upload_path  TEXT NOT NULL,
  preview_json TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  consumed_at  TEXT
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);
