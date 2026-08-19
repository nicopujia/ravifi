---
summary: 'Contract of the shared pure-domain workspace: calendar math, metric codecs, zod validation, delta and chart projections, CSV column source of truth, and DTO types.'
---

# Shared domain core (`@ravifi/shared`)

Every rule that both the browser and the server must agree on lives here exactly once. Duplicating any of it in `client` or `server` is the failure this document exists to prevent: divergent validation would let the client accept what the API rejects, or let import accept what the form rejects.

## `calendar/`

Date values are `YYYY-MM-DD` strings (`type DateString = string`). Conversions go through epoch-day integers; no `Date`, no time zones, no timestamps (`functional/01-product-scope.md` § Project calendar).

Required surface:

- `parseDateString`, `formatDateString`, `toEpochDay`, `fromEpochDay`, `addDays`, `compareDates`, `isValidDateString`.
- `projectRange({ startDate, durationDays }) -> { firstDate, lastDate }`.
- `projectDay(date, project) -> number` and `dateForProjectDay(day, project) -> DateString`.
- `isWithinProject(date, project) -> boolean`.
- `milestoneDays(durationDays) -> number[]` — the multiples of 50 within the duration, used by both reminder scheduling and any UI that mentions milestones.
- `snapshotsOutsideRange(dates, project) -> DateString[]` — the blocking-date list needed by project edit and by import preview.

Gregorian proleptic arithmetic only; no locale parsing. Display formatting of calendar dates is a client concern and uses `Intl` there.

## `metrics/`

Per-field codecs, each with `parse(input: string) -> Result`, `serialize(value) -> string` (CSV/canonical form) and `format(value, opts) -> string` (display form):

- `weightKg`: canonical positive decimal text (see `architecture/02-data-model.md`); helpers `addDecimal`, `subtractDecimal`, `compareDecimal` operate on the text form without floating point.
- `reps`: nonnegative integer; distinguishes `0` from absent.
- `runTime`: parses `m:ss` (seconds `00`–`59`, total > 0) to integer seconds; `format` renders `m:ss` with two second digits; `formatSignedDuration(deltaSeconds)` renders the signed duration used by comparison deltas.
- `FieldParseError` codes are stable strings (e.g. `weight_not_positive`, `run_seconds_out_of_range`) that both the API error envelope and client field messages key off; the human sentences are composed in the client.

## `validation/`

Zod schemas, the single authority for accept/reject:

- `snapshotInputSchema` — date plus the six optional metrics plus notes, with the blank/zero semantics of `functional/03-snapshots.md` § Snapshot fields and blank semantics. Photo presence is **not** part of this schema: the interactive-photo requirement is enforced by the create/update service and the client form, because import is exempt.
- `projectInputSchema` — nonblank trimmed name, valid start date, integer duration >= 1.
- `registrationSchema`, `signInSchema`, `passwordSchema`, `usernameSchema`.
- `usernameSchema` fixes the URL-safe identifier shape: 2–30 characters, `[A-Za-z0-9_-]`, first character alphanumeric; normalization to lower case is exported as `normalizeUsername`. `RESERVED_USERNAMES` is exported from here so registration and username change share one list.
- `normalizeEmail` lower-cases and trims for uniqueness and lookup.

Schemas return field-keyed issues using the API field names of `architecture/04-api-contract.md`, so a server rejection can be rendered by the client form without translation.

## `progress/`

Pure projections over a snapshot list, used by owner views and public profiles alike:

- `sortNewestFirst(snapshots)` and `sortOldestFirst(snapshots)` — ordering by `snapshotDate` only, per `functional/04-progress-views.md` § Timeline home.
- `orderComparisonSides(a, b) -> { earlier, later }` — the left/right rule of `functional/04` § Side-by-side comparison.
- `computeDeltas(earlier, later) -> DeltaSet` — one entry per metric, present only when both sides have a value; each entry carries `{ metric, magnitude, sign: '+' | '-' | '0' }` and, for the run metric, `direction: 'faster' | 'slower' | 'same'` so the non-colour requirement of `functional/08-visual-design-and-theming.md` § Legibility and accessibility is satisfiable from data, not from styling.
- `buildChartSeries(snapshots, project) -> ChartSeriesSet` — five series definitions (weight, pull-ups, push-ups, pistols as two labelled series, run time) with points `{ projectDay, date, value }`, only for non-null values, ordered by project day, plus `xDomain: [1, durationDays]` and per-series `unit`, `invertY`, and `valueFormat` metadata.

Because chart and delta semantics live here, the chart component and the compare view contain no metric-specific arithmetic.

## `csv/`

See `architecture/08-import-export-pipeline.md` for the pipeline. This module owns the data:

- `V1_COLUMNS` — the ordered column descriptors of `functional/07-import-export.md` § Version 1 CSV schema, each with name, applicable record type, requirement, and a serialization note. Export order, import header resolution, and the public documentation table are all generated from this array; hand-written duplicates of the column list are forbidden.
- `FORMAT_VERSION = '1'`.
- `serializeProjectRow`, `serializeSnapshotRow`, `parseProjectRow`, `parseSnapshotRow` returning row-level issue codes.

## `api/`

DTO types and constants shared by both sides: request/response interfaces, `ApiErrorCode` union, `CONFLICT_POLICIES`, and `QUERY_KEYS`. Types only — no fetch logic, no Fastify types.

## Rules

- No I/O, no randomness, no ambient clock. Functions that need "now" take a `DateString` or an instant parameter, so tests and the server clock stay deterministic.
- Deep imports into `shared/src/...` from other workspaces are not part of the contract; everything used elsewhere is re-exported from `shared/src/index.ts`.
