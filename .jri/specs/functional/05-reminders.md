---
summary: Defines opt-in installed-PWA push notifications at 8:00 AM local time every 50 project days, independent of existing snapshots, including rescheduling rules.
---

# Measurement-day reminders

## Schedule

Ravifi schedules measurement-day reminders on every project day divisible by 50 and inside the active project duration:

`Day 50, Day 100, Day 150, ...`

For a project lasting `D` days, the scheduled days are all positive multiples of 50 less than or equal to `D`. A project shorter than 50 days has no scheduled reminder.

The owner's 1000-day project therefore has 20 scheduled reminders, including Days 100, 500, and 1000.

The calendar date for reminder Day `N` is the project start date plus `N - 1` days.

## Delivery time and local time

Each reminder is an installed-PWA web-push notification targeted for 8:00 AM local time on its scheduled calendar date.

Local time means the current browser or operating-system time zone associated with the enabled PWA installation. When Ravifi observes that an enabled installation's time zone has changed, future notifications for that installation use the new local time zone.

Each enabled installation receives no more than one Ravifi notification for a given 50-day milestone. Operating-system or network push delivery may be delayed, but Ravifi must schedule the notification for 8:00 AM and must not replace it with email.

## Enabling notifications

Reminder delivery requires:

- installation of the PWA;
- a deliberate user action to enable reminders for that installation; and
- browser or operating-system notification permission.

Ravifi does not claim reminders are enabled before permission is granted. If permission is denied, revoked, or unavailable, the app shows a clear disabled state and practical instructions for changing the relevant device or browser permission. The user can disable reminders for an installation.

No email-reminder fallback is provided.

## Snapshot-independent ritual

A scheduled reminder is sent regardless of snapshot activity. It is not suppressed when the user:

- created a snapshot shortly before the milestone;
- already created a snapshot on the milestone date; or
- has no blank or missing metrics.

The notification marks the measurement ritual rather than detecting missing data.

Activating the notification opens Ravifi at the milestone date's snapshot flow. If that date already has a snapshot, Ravifi opens the existing snapshot rather than attempting to create a duplicate.

## Project changes

After a project start-date or duration edit, all future reminder dates are recalculated from the updated project calendar.

- Milestones removed by a shorter duration are no longer scheduled.
- Newly included future milestones are scheduled.
- Changing the start date moves future milestone calendar dates.
- Ravifi does not send catch-up notifications for recalculated dates whose 8:00 AM delivery time has already passed.

Account deletion disables all reminder delivery associated with that account.
