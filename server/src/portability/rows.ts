/**
 * The row-level validation stages: the project row older exports carry, the snapshot rows and
 * duplicate dates (`architecture/08-import-export-pipeline.md` § Validation stages).
 *
 * Field syntax belongs to the shared codec; this module owns only what needs the whole file:
 * which rows are snapshot rows and which dates are claimed twice.
 */

import {
  detectRecordType,
  parseSnapshotRow,
  type CsvSnapshotRow,
  type DateString,
  type ImportRowIssue,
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

/**
 * Files exported before projects were removed carry a `project` row. It describes nothing the
 * account still has, so it is skipped and never counted.
 *
 * Every other row is handed on, including rows carrying an unknown `record_type`: an unknown type
 * is a ROW error, so it must not vanish from the counts here.
 */
export function dropProjectRows(rows: PhysicalRow[], index: HeaderIndex): PhysicalRow[] {
  return rows.filter((row) => detectRecordType(index.toRecord(row)) !== 'project');
}

/**
 * Per-row field validation through the shared codec. Issues are
 * collected per row rather than short-circuited, so the preview explains a row once and fully.
 */
export function validateSnapshotRows(
  rows: PhysicalRow[],
  index: HeaderIndex,
): { valid: ParsedSnapshotRow[]; invalid: InvalidImportRow[] } {
  const valid: ParsedSnapshotRow[] = [];
  const invalid: InvalidImportRow[] = [];

  for (const row of rows) {
    const parsed = parseSnapshotRow(index.toRecord(row));
    if (!parsed.ok) {
      invalid.push({ rowNumber: row.rowNumber, issues: parsed.issues });
      continue;
    }
    valid.push({ rowNumber: row.rowNumber, row: parsed.value });
  }

  return { valid, invalid };
}

/** The issue every row of a duplicated date carries. */
export const DUPLICATE_DATE_ISSUE: ImportRowIssue = { field: 'date', code: 'snapshot_date_duplicated' };

/**
 * EVERY row sharing a date is invalidated — there is no file-order winner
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
