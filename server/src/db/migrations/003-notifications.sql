-- Schema version 3: reminders by push notification.
--
-- Additive only. Every existing account starts on the monthly frequency, and no account has a
-- device until somebody turns notifications on there.

ALTER TABLE accounts ADD COLUMN reminder_frequency TEXT NOT NULL DEFAULT 'monthly'
  CHECK (reminder_frequency IN ('weekly', 'twice_monthly', 'monthly', 'quarterly'));

CREATE TABLE push_subscriptions (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  endpoint     TEXT NOT NULL UNIQUE,   -- identifies one browser on one device
  p256dh_key   TEXT NOT NULL,
  auth_key     TEXT NOT NULL,
  time_zone    TEXT NOT NULL,          -- IANA zone the device last reported
  handled_date TEXT,                   -- latest local date already sent or passed over
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX push_subscriptions_account ON push_subscriptions(account_id);
