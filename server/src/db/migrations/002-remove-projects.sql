-- Schema version 2: an account holds its snapshots directly. Projects, reminders and push
-- subscriptions are gone.
--
-- The order matters. With foreign keys on, dropping `projects` first would delete its rows and
-- cascade into `snapshots`, so the snapshots are copied out and the old table is dropped before
-- anything it references.

CREATE TABLE snapshots_v2 (
  id                 TEXT PRIMARY KEY,
  account_id         TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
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
  UNIQUE (account_id, snapshot_date)
);

INSERT INTO snapshots_v2
  (id, account_id, snapshot_date, weight_kg, pull_ups, push_ups, pistol_squats_left,
   pistol_squats_right, run_1km_seconds, notes_markdown, photo_id, created_at, updated_at)
SELECT s.id, p.account_id, s.snapshot_date, s.weight_kg, s.pull_ups, s.push_ups,
       s.pistol_squats_left, s.pistol_squats_right, s.run_1km_seconds, s.notes_markdown,
       s.photo_id, s.created_at, s.updated_at
  FROM snapshots s
  JOIN projects p ON p.id = s.project_id;

DROP TABLE snapshots;
ALTER TABLE snapshots_v2 RENAME TO snapshots;
CREATE INDEX snapshots_account_date ON snapshots(account_id, snapshot_date DESC);

DROP TABLE reminder_schedule;
DROP TABLE push_subscriptions;
DROP TABLE projects;
