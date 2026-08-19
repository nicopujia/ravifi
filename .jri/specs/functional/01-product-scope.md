---
summary: Defines Ravifi’s purpose, hosted PWA shape, project calendar, fixed snapshot domain, core experience, cadence, and exclusions.
---

# Ravifi product scope

## Purpose

Ravifi is an occasional, photo-led fitness progress journal. It lets a person place body photos beside a small, fixed set of measurements and see change through a timeline, side-by-side comparisons, and automatic charts.

The logging ritual must be short and require no decision about which fields to track. A snapshot may omit tests that were not performed, but the same fields are always offered.

Ravifi is not a workout planner, calorie tracker, daily habit tracker, or replacement for a spreadsheet used for unrelated project tracking.

## Service shape

- The production service is available at `https://ravifi.pujia.ar`.
- It is a mobile-friendly, installable progressive web app and remains usable as a normal website without installation.
- It supports multiple accounts while keeping each account's private data isolated.
- Account, project, snapshot, and photo data use the hosted service as their source of truth rather than the current device.
- Each verified account has at most one active Ravifi project.

## Project calendar

A project has:

- a nonblank plain-text name;
- a calendar start date; and
- a positive whole-number duration in days.

Project Day 1 is the start date. For a date inside the project range:

`project day = calendar date - start date + 1`

The last project date is the start date plus `duration - 1` calendar days. Project-day calculations use calendar dates rather than elapsed hours or timestamps.

Every project-day display uses the account's duration, for example `Day 237 of 1000`. The project day is the primary date wherever a snapshot is summarized, while the calendar date remains visible.

The owner's configured project is:

- name: `The 1000-Day Project`;
- Day 1: `2026-08-24`;
- duration: `1000` days; and
- Day 1000: `2029-05-20`.

Other accounts choose their own name, start date, and duration and are not placed on the owner's calendar.

## Snapshot domain

A snapshot belongs to one project and one calendar date. A project can have no more than one snapshot for a calendar date.

The fixed snapshot fields are:

1. photo;
2. weight in kilograms;
3. maximum chest-to-bar pull-ups;
4. maximum strict floor push-ups;
5. maximum pistol squats on the left leg;
6. maximum pistol squats on the right leg;
7. 1 km run time; and
8. optional Markdown notes.

Height, barbell lifts, muscle-up count, run distance, calories, and workout-program details are not snapshot fields. The run distance is fixed at 1 km and is never entered separately.

## Defined progress experience

The authenticated app provides four central activities:

- create or edit a snapshot;
- browse a newest-first photo timeline;
- compare two snapshots side by side; and
- view automatic charts for every numeric field.

No chart builder, metric picker, or per-snapshot field configuration is provided.

## Cadence

Snapshots are occasional rather than daily. Ravifi must not impose daily logging, streaks, missing-day warnings, or daily reminders. The only defined reminder cadence is every 50 project days.

## Excluded features

The defined product does not include:

- multiple simultaneous or archived projects per account;
- workout or meal programming;
- calorie tracking;
- goals or target-setting workflows;
- AI insights;
- user-created charts;
- public profile discovery, search, or a user directory;
- email reminders;
- queued offline snapshot changes; or
- a manual light/dark theme selector.
