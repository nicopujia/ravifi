/**
 * Validation stages 4, 5 and 6 — the project row, the snapshot rows and duplicate dates
 * (`architecture/08-import-export-pipeline.md` § Validation stages).
 *
 * Field syntax belongs to the shared codec; this module owns only what needs the whole file: how
 * many project rows there are, whether a syntactically valid date falls inside the imported
 * project's range, and which dates are claimed twice.
 */

import {
  detectRecordType,
  isWithinProject,
  parseProjectRow,
  parseSnapshotRow,
  type CsvProjectRow,
  type CsvSnapshotRow,
  type DateString,
  type ImportRowIssue,
  type ProjectCalendar,
} from '@ravifi/shared';
import type { PhysicalRow } from './decode.js';
import type { HeaderIndex } from './headers.js';

/** One rejected row, addressed by its physical CSV line. */
export interface InvalidImportRow {
  rowNumber: number;
  issues: ImportRowIssue[];
}

/** One accepted snapshot row, before its photo reference has been resolved. */
export interface ParsedSnapshotRow {
  rowNumber: number;
  row: CsvSnapshotRow;
}

export type ProjectRowFailureReason =
  | 'project_row_missing'
  | 'project_row_duplicated'
  | 'project_row_invalid';

export type ProjectRowResult =
  | { ok: true; rowNumber: number; project: CsvProjectRow; snapshotRows: PhysicalRow[] }
  | { ok: false; reason: ProjectRowFailureReason; issues?: ImportRowIssue[] };

/**
 * Stage 4. Exactly one `project` row must exist and be valid; anything else is a file-level error
 * because the imported range — which every snapshot row is judged against — cannot be established
 * without it (`functional/07-import-export.md` § Project-row validation).
 *
 * Every other row is handed on to stage 5, including rows carrying an unknown `record_type`: an
 * unknown type is a ROW error, not a file error, so it must not vanish from the counts here.
 */
export function extractProjectRow(rows: PhysicalRow[], index: HeaderIndex): ProjectRowResult {
  const projectRows: PhysicalRow[] = [];
  const snapshotRows: PhysicalRow[] = [];

  for (const row of rows) {
    if (detectRecordType(index.toRecord(row)) === 'project') projectRows.push(row);
    else snapshotRows.push(row);
  }

  const [first, second] = projectRows;
  if (!first) return { ok: false, reason: 'project_row_missing' };
  if (second) return { ok: false, reason: 'project_row_duplicated' };

  const parsed = parseProjectRow(index.toRecord(first));
  if (!parsed.ok) return { ok: false, reason: 'project_row_invalid', issues: parsed.issues };

  return { ok: true, rowNumber: first.rowNumber, project: parsed.value, snapshotRows };
}

/**
 * Stage 5. Per-row field validation through the shared codec, plus the one rule the codec cannot
 * know: the date must fall inside the range the project row just established. Issues are
 * collected per row rather than short-circuited, so the preview explains a row once and fully.
 */
export function validateSnapshotRows(
  rows: PhysicalRow[],
  index: HeaderIndex,
  calendar: ProjectCalendar,
): { valid: ParsedSnapshotRow[]; invalid: InvalidImportRow[] } {
  const valid: ParsedSnapshotRow[] = [];
  const invalid: InvalidImportRow[] = [];

  for (const row of rows) {
    const parsed = parseSnapshotRow(index.toRecord(row));
    if (!parsed.ok) {
      invalid.push({ rowNumber: row.rowNumber, issues: parsed.issues });
      continue;
    }
    if (!isWithinProject(parsed.value.date, calendar)) {
      invalid.push({ rowNumber: row.rowNumber, issues: [{ field: 'date', code: 'date_outside_project' }] });
      continue;
    }
    valid.push({ rowNumber: row.rowNumber, row: parsed.value });
  }

  return { valid, invalid };
}

/** The issue every row of a duplicated date carries. */
export const DUPLICATE_DATE_ISSUE: ImportRowIssue = { field: 'date', code: 'snapshot_date_duplicated' };

/**
 * Stage 6. EVERY row sharing a date is invalidated — there is no file-order winner
 * (`functional/07-import-export.md` § Snapshot-row validation). Picking the first or the last
 * would make the imported result depend on how the user's spreadsheet happened to sort, which is
 * precisely the silent data loss the rule exists to prevent.
 */
export function invalidateDuplicateDates(
  valid: ParsedSnapshotRow[],
): { valid: ParsedSnapshotRow[]; invalid: InvalidImportRow[] } {
  const byDate = new Map<DateString, ParsedSnapshotRow[]>();
  for (const parsed of valid) {
    const group = byDate.get(parsed.row.date);
    if (group) group.push(parsed);
    else byDate.set(parsed.row.date, [parsed]);
  }

  const survivors: ParsedSnapshotRow[] = [];
  const invalid: InvalidImportRow[] = [];
  for (const group of byDate.values()) {
    const [only] = group;
    if (group.length === 1 && only) survivors.push(only);
    else for (const row of group) invalid.push({ rowNumber: row.rowNumber, issues: [DUPLICATE_DATE_ISSUE] });
  }

  survivors.sort((a, b) => a.rowNumber - b.rowNumber);
  return { valid: survivors, invalid };
}
