# The Ravifi CSV and ZIP format

This page documents the file format Ravifi exports and accepts, so you can build a compatible file
without using Ravifi's own exporter. It is version `1` of the format.

Once version 1 is published it stays accepted. A future incompatible schema will use a new
`format_version` value rather than quietly changing what version 1 means.

## What you can import

Ravifi accepts either of these:

- a bare `snapshots.csv` file; or
- a ZIP archive containing `snapshots.csv` at its root, plus any photos that file references.

A bare CSV cannot carry photos. A ZIP can.

## What an export contains

Exporting produces one ZIP archive holding `snapshots.csv` at the root and every stored snapshot
photo under `photos/`. That archive is a complete portable backup of the project's data: the project
name, start date and duration; every snapshot date; every measurement including tested zeroes; which
values were left blank; the Markdown source of your notes; whether a snapshot has a photo; and the
photos themselves.

Your account credentials, email address, username, profile-visibility setting, and notification
settings are not project data and are never exported.

An empty project still exports a valid archive containing a `snapshots.csv` with just the project
row and no photo files.

## File encoding

The CSV is UTF-8 and follows the usual RFC 4180 conventions for commas and quoting. On import,
Ravifi accepts UTF-8 with or without a byte-order mark, and accepts both LF and CRLF line endings.
Empty physical lines outside quoted fields are ignored.

## Rows

There is one header row, then exactly one `project` row, then zero or more `snapshot` rows.

Exports write the project row first and the snapshot rows in ascending calendar-date order. On
import, row order does not matter.

Columns are matched by header name, not position, so your columns may appear in any order. Every
column listed below must be present exactly once. Additional columns Ravifi does not recognise are
ignored. A missing or duplicated column, unreadable CSV, an unsupported format version, or a ZIP
with no `snapshots.csv` at its root is a file-level error that blocks the whole import.

## Columns

<!-- COLUMN_TABLE -->

## Serialization rules

- Dates use `YYYY-MM-DD` in the Gregorian calendar.
- Weight uses a period as the decimal separator, with no thousands separator and no exponent
  notation. It must be greater than zero.
- Repetition values are base-10 digits with no decimal part.
- The 1 km time uses one or more minute digits, a colon, and exactly two second digits from `00`
  to `59` — for example `4:30` or `12:05`. `0:00` is not a valid time.
- A measurement that was not tested, a missing note, and a missing photo are all written as an
  empty field.
- A tested value of zero repetitions is written as `0`, not left blank. Blank and `0` mean
  different things and Ravifi keeps them different everywhere.
- Notes hold the Markdown source exactly as written, quoted normally when they contain commas,
  double quotes, or line breaks.
- Exported photos are written to `photos/YYYY-MM-DD.jpg` and are the same processed images Ravifi
  displays. A snapshot with no photo has a blank `photo_file` and no placeholder file.

## Blank values

A blank measurement means "not tested on that day". Ravifi stores and displays it as missing. It is
never treated as zero: it produces no chart point, and no comparison delta.

A row may carry only a date and leave every measurement, note, and photo blank. That is valid.

## The project row

Exactly one `project` row must be present. It needs `format_version` of `1`, a non-blank project
name, a valid start date, and a whole-number duration of at least 1. Every snapshot-only column on
that row must be blank.

The project range runs inclusively from the start date through the start date plus `duration - 1`
days.

A missing, duplicated, or invalid project row is a file-level error, and nothing is imported from
such a file.

## Snapshot rows

For each `snapshot` row: `format_version` must be `1`, every project-only column must be blank, and
`snapshot_date` must be a valid date inside the imported project's range. Where present, weight must
be a positive decimal, repetition fields must be whole numbers of zero or more, and the run time
must be a valid `m:ss` value greater than zero.

If two or more rows use the same snapshot date, every row involved in that duplicate is invalid.
Ravifi does not use file order to pick a winner.

An unrecognised `record_type` makes that row invalid.

## Photo references

In a bare CSV, `photo_file` must be blank. A non-blank reference in a bare CSV makes that row
invalid, because there is no photo to attach.

In a ZIP:

- a blank `photo_file` is valid and creates a snapshot with no photo;
- a non-blank path must be a safe relative path inside the archive, with no absolute path and no
  `..` traversal;
- the file must exist in the archive and decode as a JPEG, PNG, or WebP still image;
- a missing, unsafe, or undecodable image makes that row invalid; and
- files in the archive that no row references are ignored.

Imported images are processed into Ravifi's normal comparison photo. Re-importing an archive Ravifi
exported restores the original photos unchanged.

## Preview before anything changes

Import never modifies your data before you confirm. Uploading a file first produces a preview
showing:

- the source project's name, start date, end date, and duration;
- any project changes confirming would apply;
- the total number of snapshot rows, and how many are valid and invalid;
- how many rows land on new dates and how many collide with existing snapshots;
- how many rows have a photo and how many do not; and
- each invalid row's line number in the CSV together with the reason.

Row numbers count the header as line 1.

## What happens to the project

If your account has no project yet, confirming a valid import creates it from the project row.

If you already have a project, confirming applies the imported name, start date, and duration to it.
Your existing snapshots that do not collide stay where they are.

Before you can confirm, every existing snapshot that would remain after the import has to fit inside
the imported project's date range. If any would fall outside it, the import is blocked and the
preview lists those dates. Ravifi will not silently delete a snapshot to make a range fit.

Applying an imported start date or duration recalculates project-day labels, chart positions, and
future reminder dates, exactly as editing the project by hand would.

## Same-date conflicts

A conflict is a valid imported row whose date already exists in your project. Before confirming you
choose one policy for the whole import:

- **Skip conflicts** — every existing snapshot on a colliding date is left exactly as it is, photo
  included.
- **Replace conflicts** — each colliding snapshot is replaced in full by the imported row.

Replacement is total, not a merge. The imported measurements, blanks, notes, and photo state all
apply. A blank imported measurement replaces an existing value with a blank, and a blank
`photo_file` replaces a snapshot that had a photo with one that has none, deleting the old photo.

The policy is chosen once per import, not per row.

## Confirming

After you confirm, valid rows on new dates are imported, colliding rows are skipped or replaced
according to your policy, and invalid rows are skipped. Ravifi then reports how many rows were
imported, replaced, skipped as conflicts, and skipped as invalid.

Applying the project metadata and all valid rows is one atomic operation. If the server fails
partway through, Ravifi reports the failure and leaves your project exactly as it was, rather than
committing half an import.

## Round trip

Exporting a project and importing that archive into a verified account with no project reproduces
the project name, start date, and duration; every snapshot date; every measurement and blank;
tested zeroes; the Markdown source of notes; which snapshots have photos; and the photos themselves.

Project-day numbers and reminder dates are not stored in the file. They are recalculated from the
project's start date and duration, which is why moving a project's start date moves every day
number with it.

## Snapshots imported without a photo

Creating a snapshot in the app always requires a photo. Import is the one exception: it can create a
snapshot with no photo.

Such a snapshot behaves normally — you can view it, compare it, chart it, export it, and delete it.
The one restriction is that editing it in the app cannot be saved until you add a photo.
