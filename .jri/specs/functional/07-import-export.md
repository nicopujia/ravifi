---
summary: Locks a versioned CSV schema and ZIP layout, validation and photo-reference rules, project metadata application, preview, atomic import, skip/replace conflicts, and round-trip guarantees.
---

# CSV and ZIP portability

## Export behavior

An authenticated project owner can export the active project. Export requires connectivity and does not modify project data.

The export action produces one ZIP archive containing:

- `snapshots.csv` at the archive root; and
- every stored snapshot photo referenced by that CSV under `photos/`.

The archive is a complete portable backup of the project's defined data: project name, project start date, project duration, every snapshot date, every metric including tested zeroes, blank-value state, Markdown source, photo-presence state, and all stored photos.

Account credentials, email, username, profile-publicity setting, and notification settings are not project or snapshot data and are not exported.

An empty project still exports a ZIP containing a valid `snapshots.csv` project row and no photo files.

## Version 1 CSV schema

The CSV is UTF-8 and follows conventional RFC 4180 comma separation and quoting. Export uses one header row followed by one project row and zero or more snapshot rows.

Exported columns appear in this exact order:

| Column | Project row | Snapshot row |
| --- | --- | --- |
| `format_version` | Required value `1` | Required value `1` |
| `record_type` | Required value `project` | Required value `snapshot` |
| `project_name` | Required | Blank |
| `project_start_date` | Required ISO date | Blank |
| `project_duration_days` | Required positive integer | Blank |
| `snapshot_date` | Blank | Required ISO date |
| `weight_kg` | Blank | Optional decimal |
| `pull_ups` | Blank | Optional nonnegative integer |
| `push_ups` | Blank | Optional nonnegative integer |
| `pistol_squats_left` | Blank | Optional nonnegative integer |
| `pistol_squats_right` | Blank | Optional nonnegative integer |
| `run_1km_time` | Blank | Optional `m:ss` duration |
| `notes_markdown` | Blank | Optional Markdown source |
| `photo_file` | Blank | Optional relative ZIP path |

The project row is exported first. Snapshot rows are exported in ascending calendar-date order.

### Serialization rules

- Dates use `YYYY-MM-DD` Gregorian calendar form.
- Weight uses a period as decimal separator, no thousands separator, and no exponent notation.
- Rep values use base-10 digits with no decimal part.
- Run time uses one or more minute digits, a colon, and exactly two second digits from `00` through `59`; `0:00` is invalid.
- A missing metric, missing note, or missing photo is an empty CSV field.
- A tested rep value of zero is serialized as `0`, not blank.
- Notes contain the preserved Markdown source and use normal CSV quoting when they contain commas, quotes, or line breaks.
- Exported photos use paths of the form `photos/YYYY-MM-DD.jpg` and correspond to the processed image used by Ravifi.
- A photo-less imported snapshot has a blank `photo_file` value and no generated placeholder file.

## Accepted CSV files

Import accepts either:

- a bare compatible `snapshots.csv`; or
- a ZIP containing a compatible `snapshots.csv` at its root and any referenced photos.

The importer accepts UTF-8 with or without a byte-order mark and accepts common LF or CRLF line endings.

Import resolves columns by header name. All Version 1 columns listed above must be present exactly once. Their order may differ, and additional unknown columns are ignored. Missing or duplicate required headers, unreadable CSV, unsupported format versions, or a missing root `snapshots.csv` are file-level errors that block confirmation.

Empty physical lines outside quoted fields are ignored.

## Project-row validation

A valid file contains exactly one `project` row.

That row must have:

- `format_version` equal to `1`;
- a nonblank project name;
- a valid ISO start date;
- a positive whole-number duration; and
- all snapshot-only columns blank.

A missing, duplicate, or invalid project row is a file-level error. No data can be imported from such a file.

The project range is inclusive from the start date through start date plus `duration - 1` days.

## Snapshot-row validation

For each `snapshot` row:

- `format_version` must equal `1`;
- project-only columns must be blank;
- `snapshot_date` must be a valid ISO date inside the imported project's range;
- weight, if present, must be a positive ordinary decimal;
- rep fields, if present, must be nonnegative whole numbers;
- run time, if present, must use valid `m:ss` form and be greater than zero;
- blank values retain the not-tested semantics; and
- notes may be blank and otherwise remain Markdown source.

A row may contain a date while leaving every metric, note, and photo blank. This is valid because imports are allowed to create photo-less snapshots.

If multiple CSV rows use the same snapshot date, every row participating in that duplicate is invalid. The importer does not use file order to choose a winner.

An unknown `record_type` is a row-level error.

## Photo references

For a bare CSV, `photo_file` must be blank. A nonblank reference in a bare CSV makes that snapshot row invalid because no photo payload is available.

For ZIP import:

- a blank `photo_file` is valid and creates a photo-less snapshot;
- a nonblank path must be a safe relative archive path with no absolute path or parent-directory traversal;
- the referenced file must exist and decode as a supported still JPEG, PNG, or WebP image;
- a missing, unsafe, or undecodable referenced image makes that snapshot row invalid; and
- unreferenced archive files are ignored.

Imported images are processed into Ravifi's normal comparison-photo representation. Importing an archive exported by Ravifi must restore its photos without a visible loss of comparison quality.

## Preview

Import never changes data before preview and explicit confirmation.

The preview shows:

- source project name, start date, end date, and duration;
- any project metadata changes that confirmation would apply;
- total snapshot rows;
- valid-row count;
- invalid-row count;
- new-date count;
- same-date conflict count;
- photo-present and photo-missing counts; and
- each invalid row's CSV row number and human-readable reason.

Conflicting valid rows remain valid and are handled by the selected conflict policy.

## Applying project metadata

If the verified account has no active project, confirming a valid import creates the active project from the project row.

If an active project already exists, confirmation applies the imported project name, start date, and duration to that active project. Existing nonconflicting snapshots remain in place.

Before confirmation is allowed, every existing snapshot that will remain after the import must fit inside the imported project range. If any would be outside it, the operation is blocked and the preview identifies those dates. The import does not silently delete them.

Applying imported start date or duration recalculates project-day labels, charts, and future reminder dates in the same way as a manual project edit.

## Same-date conflicts

A conflict exists when a valid imported snapshot date already exists in the active project.

Before confirmation, the user selects one policy for the entire operation:

- `Skip conflicts`: leave every existing conflicting snapshot and its photo unchanged; or
- `Replace conflicts`: replace each conflicting snapshot in full with the imported row.

A replacement applies the imported date, metric values, blank states, notes source, and photo state. Therefore, replacing with a blank `photo_file` creates a photo-less snapshot and removes the old live photo. Blank imported metrics replace existing values with blanks rather than preserving them.

The policy is chosen once per import, not separately per row.

## Confirmation and result

After explicit confirmation:

- valid new rows are imported;
- valid conflict rows are skipped or replaced according to the selected policy;
- invalid rows are skipped; and
- the result summarizes imported, replaced, conflict-skipped, and invalid-skipped counts.

The confirmed application of project metadata and all valid rows is atomic. If a server error prevents completion, Ravifi reports failure and leaves the pre-import project unchanged rather than committing an unexplained partial import.

An imported photo-less snapshot can be viewed, compared, charted, exported, or deleted. As defined in `03-snapshots.md`, a later interactive edit cannot be saved until a photo is added.

## Round-trip requirement

Exporting a project and importing that archive into a verified account with no project must reproduce:

- project name, start date, and duration;
- all snapshot dates;
- all numeric values and blanks;
- tested zeroes;
- Markdown source;
- photo-present and photo-missing states; and
- all snapshot photos at comparison-worthy quality.

Derived project-day numbers and reminders are recalculated from the restored project metadata rather than serialized as independent values.

## Public format documentation

Ravifi publishes the accepted CSV and ZIP format at a page accessible without signing in and links it from relevant import help. The public documentation must include the column table, serialization rules, blank semantics, photo-reference behavior, validation rules, preview behavior, project-metadata behavior, and skip-versus-replace conflict policy.

Once Version 1 is published, compatible Version 1 imports remain accepted. A future incompatible schema must use a new `format_version` rather than silently changing Version 1 semantics.
