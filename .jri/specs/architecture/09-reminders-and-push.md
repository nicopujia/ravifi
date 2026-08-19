---
summary: VAPID transport, endpoint-as-installation identity with time-zone tracking, materialized reminder schedule state machine, dispatch loop with no-catch-up ceiling, service-worker handlers, and client enablement enum.
---

# Reminders and Web Push

Schedule, delivery time, enablement, and recalculation rules are in `functional/05-reminders.md`. This document fixes the delivery mechanism and the state machine that makes "exactly one notification per installation per milestone, at 08:00 local, never as catch-up" a property of the data rather than of timing luck.

## Transport

- Web Push with VAPID (`web-push`), keys from configuration, subject `mailto:` the configured support address. Keys are generated once per environment and stored outside the repository; rotating them invalidates every existing subscription, so they belong in the operational secret set (`architecture/12-operations-and-deployment.md`).
- No third-party push service, no email fallback of any kind.

## Installation identity

A row in `push_subscriptions` is one installation. Identity is the push `endpoint` (unique). `PUT /api/push/subscriptions` upserts by endpoint, which makes re-subscription after browser key rotation idempotent and prevents duplicate deliveries to the same installation.

Each row stores the IANA `time_zone` reported by that installation. The client reports it on subscribe and on every app start, and a changed value triggers a schedule recomputation for that subscription — this is the mechanism behind the time-zone-change rule of `functional/05` § Delivery time and local time.

## Materialized schedule

`reminder_schedule` holds one row per `(subscription_id, milestone_day)` with `target_date`, `due_at` (the UTC instant of 08:00 in the subscription's zone on `target_date`, computed with `luxon`), and a state.

```
                 recompute
pending ──────────────────────────► pending (due_at updated)
   │ due_at in past at recompute ──► suppressed      (never sent: no catch-up)
   │ dispatch success ────────────► sent            (terminal)
   │ dispatch retryable failure ──► pending (attempts++)
   │ attempts exhausted / expired ► failed          (terminal)
milestone no longer in range ─────► row deleted (only if pending/suppressed)
```

`sent` and `failed` rows are never revived or deleted by recomputation; that is what guarantees at most one notification per installation per milestone even across project edits, time-zone changes, and restarts.

`recomputeSchedule(accountId)` is the single entry point, called after: subscription create/enable, time-zone change, project create, project edit, import apply, and account deletion (which cascades the rows away). For every enabled subscription it computes `milestoneDays(durationDays)` from `@ravifi/shared`, then reconciles rows as above. Disabled subscriptions have their `pending` rows deleted.

Ambiguous or skipped local times (DST transitions) resolve to `luxon`'s default forward-shift behavior; the resulting instant is stored, so later reads never re-derive it.

## Dispatch loop

The `reminder-dispatch` job (60 s, single process) selects `state = 'pending' AND due_at <= now` ordered by `due_at`, capped per tick, and for each:

- Sends `{ type: 'milestone', milestoneDay, targetDate, url: '/snapshots/new?date=<targetDate>' }` with `tag: 'ravifi-milestone-<day>'` and TTL 12 hours.
- `201/2xx` -> `sent`, `sent_at` recorded, `failure_count` reset.
- `404`/`410` (gone) -> delete the subscription row (cascading its pending rows); the installation no longer exists.
- `429`/`5xx`/network -> `attempts++`, keep `pending`, exponential backoff by skipping the next `2^attempts` ticks; after 5 attempts or once `now > due_at + 12h`, mark `failed`.
- The 12-hour ceiling implements "no catch-up": a due row that ages past the same-day window is abandoned rather than delivered late.

Delivery is not gated on snapshot existence anywhere in the loop; the scheduler has no access to snapshot state, which structurally satisfies `functional/05` § Snapshot-independent ritual.

## Service worker

`client/src/sw.ts`:

- `push` handler shows the notification with `tag`, `data.url`, and an icon from the manifest set; a malformed payload is ignored.
- `notificationclick` closes the notification and focuses an existing client at the app origin, navigating it to `data.url`, or opens a new window there.
- The route handling `/snapshots/new?date=` checks the cached snapshot list and redirects to that date's detail/edit route when a snapshot exists, so the notification never starts a duplicate.

## Enablement state in the client

`lib/push.ts` derives one enum from `Notification.permission`, the service-worker registration, the existing `PushSubscription`, and the server's subscription record: `unsupported | not_installed | permission_default | permission_denied | enabled | disabled`. The reminders settings view renders instructions and controls from that enum only, so no code path can claim reminders are on before the browser has granted permission and the server has stored the subscription (`functional/05` § Enabling notifications).
