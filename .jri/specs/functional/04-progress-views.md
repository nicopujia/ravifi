---
summary: Specifies primary progress navigation, newest-first timeline cards, snapshot detail, chronological side-by-side comparison and deltas, and fixed automatic charts.
---

# Timeline, comparison, and charts

## Primary navigation

The authenticated app provides direct navigation among:

- Timeline;
- Compare;
- Charts; and
- account or project settings.

On mobile, Timeline, Compare, and Charts are persistent primary destinations, with a prominent control for starting a snapshot. A wider layout may reposition the same destinations without changing their hierarchy or capabilities.

All progress views update after a successful create, edit, delete, import, or project-calendar change.

## Timeline home

Timeline is the authenticated home view.

Snapshot cards are sorted by snapshot calendar date from newest to oldest, not by creation or modification time. Because there is at most one snapshot per date, no tie-breaking rule is needed.

Each card shows:

- the snapshot photo, or a clear photo-missing state for an imported photo-less snapshot;
- `Day N of D` as its primary date;
- the calendar date;
- weight if filled;
- pull-ups if filled;
- push-ups if filled;
- left and right pistol values independently when filled; and
- 1 km time if filled.

Blank metrics are omitted rather than displayed as zero, an em dash, or a failed test.

The newest card appears first and receives the strongest visual emphasis while remaining consistent with the quiet journal design. Project day must be visible without opening the card.

Tapping or activating a card opens the snapshot detail view. The timeline also contains a clear control to start a new snapshot.

When no snapshots exist, Timeline shows a restrained empty state explaining that the first snapshot begins the journal and provides the new-snapshot control.

## Snapshot detail

The detail view presents the photo prominently, followed by project day, calendar date, filled metrics, and safely rendered notes. It exposes owner-only edit and delete actions.

Public-profile visitors receive a read-only equivalent without account controls.

## Side-by-side comparison

Compare is a dedicated view. With two or more snapshots, it initially selects the earliest snapshot and the latest snapshot.

The two selected photos remain side by side, including on mobile. Each side includes a snapshot selector and displays beneath the photo:

- project day;
- calendar date; and
- every numeric value filled in that snapshot.

Each selector can choose any snapshot. Ravifi keeps the chronologically earlier selected snapshot on the left and the later selected snapshot on the right. If the same snapshot is selected on both sides, both sides show it and all available deltas are zero.

With exactly one snapshot, Compare shows that snapshot on both sides with a quiet indication that another snapshot is needed for a meaningful comparison. With no snapshots, it shows an empty state and no fabricated comparison.

### Deltas

Between the two sides, Ravifi displays a delta only when both snapshots contain the corresponding metric. Blank values are never converted to zero and produce no delta.

Deltas are later value minus earlier value for:

- weight, in kilograms;
- pull-ups, in repetitions;
- push-ups, in repetitions;
- left pistol squats, in repetitions;
- right pistol squats, in repetitions; and
- 1 km time.

Weight and rep deltas use an explicit plus, minus, or zero sign. Run-time delta is formatted as a signed duration. A negative run delta is additionally described as faster, and a positive run delta as slower, so an improvement cannot be mistaken for regression.

Notes are not part of comparison deltas.

## Automatic charts

Charts is a dedicated view containing one automatically generated line chart for each numeric category:

1. weight;
2. pull-ups;
3. push-ups;
4. pistol squats, with left and right as distinct labeled lines on one chart; and
5. 1 km run time.

There is no chart builder, metric selection, range selector, or user-defined aggregation.

For every chart:

- the x-axis is project day and spans Day 1 through the active project's duration;
- only snapshots with a nonblank value for that metric produce points;
- zero rep values are plotted as tested zeroes;
- missing values produce no zero point;
- points are ordered by project day; and
- line segments connect consecutive observed points without inventing intermediate values.

A one-point series displays a visible point without fabricating a trend. A metric with no points displays a restrained no-data state.

Weight is labeled in kilograms, rep charts are labeled as repetitions, and run-chart values are formatted as `m:ss` durations.

The run chart uses a reversed vertical scale so lower and faster times appear visually higher. It is clearly labeled as time rather than as a generic higher-is-better score.

Charts provide an accessible way to inspect the exact project day, calendar date, and value of each point through tap, pointer, or keyboard interaction. Pistol lines must remain distinguishable without relying on color alone.

## Effects of data changes

- Creating a snapshot adds it to Timeline, selectors, deltas, and applicable charts.
- Editing a date or metric reorders and recalculates all affected views.
- Replacing a photo changes its timeline, detail, comparison, and public presentation.
- Deleting a snapshot removes it from all progress views.
- Editing project start date or duration recalculates every project-day label and chart x-coordinate while leaving snapshot calendar dates unchanged.
