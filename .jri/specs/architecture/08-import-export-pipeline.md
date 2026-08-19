---
summary: Single CSV schema module, streaming export, staged preview/confirm import with re-validation, ordered validation stages, preview/result shapes, and the write-files-then-transaction-then-unlink atomicity protocol.
---

# Import and export pipeline

Format and rules are fixed by `functional/07-import-export.md`. This document fixes where the format lives, how validation is staged, and how atomicity is achieved across SQLite and the filesystem.

## One schema module

`shared/src/csv` owns `V1_COLUMNS`, `FORMAT_VERSION`, and the row codecs (`architecture/03-shared-domain-core.md`). Export serialization, import header resolution and row validation, and the public documentation table are all derived from that array. No other module may contain a literal list of column names.

A future incompatible schema adds `V2_COLUMNS` and a new version dispatcher; the v1 codec stays untouched, which is how "compatible Version 1 imports remain accepted" survives later work.

## Export

`GET /api/export` streams, never buffers:

1. Open a read transaction; load project + snapshots ordered by date ascending.
2. Create a `yazl` archive; add `snapshots.csv` generated in memory by `csv-stringify` from the shared codec (header, project row, snapshot rows).
3. For each snapshot with a photo, add the stored file by path as `photos/<snapshot_date>.jpg` (stored bytes, no re-encode).
4. Pipe the archive to the reply with the attachment filename from `architecture/04-api-contract.md`.

Only project and snapshot data enter the archive; the serializer receives a project-scoped DTO that has no access to account fields, so credentials, email, username, visibility, and notification settings cannot leak by omission failure.

## Import: two phases, one staging record

Phase 1 `POST /api/import/preview`:

1. Stream the upload to `tmp/uploads/<stagingId>`; reject over `RAVIFI_MAX_IMPORT_BYTES` with `payload_too_large`.
2. Sniff the payload: ZIP magic bytes -> `zip`, otherwise `csv`. The client's declared content type is not trusted.
3. Run the validation stages below. File-level failure -> `422 import_file_invalid` with a reason and no staging record.
4. Persist an `import_stagings` row holding the upload path and the preview JSON, TTL 30 minutes, and return `{ stagingId, expiresAt, preview }`.

Phase 2 `POST /api/import/confirm`:

1. Load the unconsumed, unexpired staging row for the requesting account (`409 import_staging_expired` otherwise).
2. **Re-run the same validation stages against the stored upload**, then apply. Confirmation never trusts the stored preview as truth: the project may have changed between preview and confirm, and re-validation is what keeps the applied result consistent with the freshly recomputed blocking checks.
3. Apply atomically, mark the staging consumed, delete the upload file, return the result summary.

Staged uploads and their files are removed by the `expired-cleanup` job.

## Validation stages

Ordered; a stage's failure class determines whether confirmation is blocked at all.

| Stage | Produces |
| --- | --- |
| 1. Container | for ZIP: readable central directory and a root `snapshots.csv`; for bare CSV: readable text. File-level errors. |
| 2. Decode | UTF-8 with optional BOM stripped, LF/CRLF tolerated, RFC 4180 parsing with physical row numbers retained. File-level errors. |
| 3. Headers | resolve `V1_COLUMNS` by name; missing or duplicated required header -> file-level error; unknown columns dropped. |
| 4. Project row | exactly one `project` row, valid fields, snapshot columns blank -> otherwise file-level error. Yields the imported project range. |
| 5. Snapshot rows | per-row field validation via the shared codec; unknown `record_type` is a row error. Yields row-level issues with row numbers. |
| 6. Duplicate dates | every row sharing a date is invalidated; no file-order winner. |
| 7. Photo resolution | bare CSV: non-blank `photo_file` invalidates the row. ZIP: path safety (no absolute path, no `..`, no leading `/`, resolved inside the archive), entry existence, and `sharp` decodability. Row-level issues. |
| 8. Conflict classification | valid rows split into new dates and same-date conflicts against the active project. |
| 9. Survivor range check | existing snapshots that would remain (all, under `skip`; non-conflicting, under `replace`) must fall inside the imported range, else a blocking condition with the offending dates. |

Stage 9 is evaluated for both policies in the preview so the UI can present the consequence of each choice before confirmation; at confirm time it is re-evaluated for the chosen policy and returns `409 import_range_conflict` with `blockingDates` if violated.

## Preview and result shapes

```ts
type ImportPreview = {
  kind: 'csv' | 'zip';
  source: { projectName, startDate, endDate, durationDays };
  projectChanges: { field: 'name'|'startDate'|'durationDays'; from: string; to: string }[];
  counts: { totalRows, validRows, invalidRows, newDates, conflicts,
            photosPresent, photosMissing };
  blocking: { code: 'import_range_conflict'; blockingDates: string[] }[];  // per policy
  invalidRows: { rowNumber: number; issues: { field?: string; code: string }[] }[];
};

type ImportResult = {
  imported: number; replaced: number; conflictSkipped: number; invalidSkipped: number;
  project: Project;
};
```

Issue codes are stable identifiers from the shared codec; the client renders sentences. Row numbers are physical CSV lines counting the header as line 1.

## Atomic application

Filesystem writes cannot roll back, so ordering is fixed:

1. Before the transaction: process every referenced image through the server processor and write the resulting files into their final photo paths (files with no DB row yet, therefore invisible and collectible by `photo-gc`).
2. In one `BEGIN IMMEDIATE` transaction: create or update the project row from the project row's metadata; insert `photos` rows; insert new snapshots; for `replace`, delete the conflicting snapshot rows and insert the imported ones in full (metrics, blanks, notes source, photo state); collect the photo ids that become unreferenced.
3. Commit.
4. After commit: unlink the replaced photos' files; on any failure before commit, roll back and unlink the files written in step 1.
5. Recompute the reminder schedule (`architecture/09-reminders-and-push.md`) because imported project metadata moves milestone dates exactly as a manual project edit does.

A `replace` is delete-plus-insert rather than field-wise update: full replacement semantics, including blanks overwriting values and photo removal, then follow from the mechanism instead of from careful field handling.

Import holds the SQLite write lock for the duration of step 2. At owner scale (hundreds of rows) this is milliseconds; heavy image work is deliberately outside the transaction in step 1.

## Setup-time import

An account with no project uses the same two endpoints; step 2 creates the project instead of updating it, and stage 9 is trivially satisfied. There is no separate setup-import code path (`functional/02-accounts-projects-and-data.md` § Project setup).
