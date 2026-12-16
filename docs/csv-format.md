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
photo under `photos/`. That archive is a complete portable backup of your journal: every snapshot
date; every measurement including tested zeroes; which values were left blank; the Markdown source
of your notes; whether a snapshot has a photo; and the photos themselves.

Your account credentials, email address, username, and profile-visibility setting are not journal
data and are never exported.

An empty journal still exports a valid archive containing a `snapshots.csv` with just the header
row and no photo files.

## File encoding

The CSV is UTF-8 and follows the usual RFC 4180 conventions for commas and quoting. On import,
Ravifi accepts UTF-8 with or without a byte-order mark, and accepts both LF and CRLF line endings.
Empty physical lines outside quoted fields are ignored.

## Rows

There is one header row, then zero or more `snapshot` rows.

Exports write the snapshot rows in ascending calendar-date order. On import, row order does not
matter.

Columns are matched by header name, not position, so your columns may appear in any order. Every
column listed below must be present exactly once. Additional columns Ravifi does not recognize are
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

## Files exported before projects were removed

Ravifi used to group snapshots into a project with a name, a start date, and a duration. Files
exported then carry one `project` row and the columns `project_name`, `project_start_date`, and
`project_duration_days`. They still import: the project row is skipped without being counted or
checked, and the project columns are ignored like any other column Ravifi does not recognize.

## Snapshot rows

For each `snapshot` row: `format_version` must be `1`, and `snapshot_date` must be a real calendar
date; any date is accepted. Where present, weight must be a positive decimal, repetition fields must
be whole numbers of zero or more, and the run time must be a valid `m:ss` value greater than zero.

If two or more rows use the same snapshot date, every row involved in that duplicate is invalid.
Ravifi does not use file order to pick a winner.

An unrecognized `record_type` makes that row invalid.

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

- the total number of snapshot rows, and how many are valid and invalid;
- how many rows land on new dates and how many collide with existing snapshots;
- how many rows have a photo and how many do not; and
- each invalid row's line number in the CSV together with the reason.

Row numbers count the header as line 1.

## Same-date conflicts

A conflict is a valid imported row whose date already exists in your journal. Before confirming you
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

Applying all valid rows is one atomic operation. If the server fails partway through, Ravifi reports
the failure and leaves your journal exactly as it was, rather than committing half an import.

## Round trip

Exporting a journal and importing that archive into a verified account with no snapshots reproduces
every snapshot date; every measurement and blank; tested zeroes; the Markdown source of notes; which
snapshots have photos; and the photos themselves.

## Snapshots imported without a photo

Creating a snapshot in the app always requires a photo. Import is the one exception: it can create a
snapshot with no photo.

You can view it, edit it, chart it, export it, and delete it. It is listed under the charts. The
timeline and comparison show only snapshots with a photo, so it joins them once you add one.
