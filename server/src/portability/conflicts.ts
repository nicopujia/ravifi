/**
 * Validation stages 8 and 9 — conflict classification and the survivor range check
 * (`architecture/08-import-export-pipeline.md` § Validation stages).
 *
 * Both are pure functions over dates. That is what lets the preview evaluate stage 9 for BOTH
 * conflict policies and the confirm phase re-evaluate it for the chosen one without a second
 * implementation drifting from the first.
 */

import {
  snapshotsOutsideRange,
  type ConflictPolicy,
  type DateString,
  type ProjectCalendar,
} from '@ravifi/shared';
import type { ResolvedImportRow } from './photos.js';

/** Valid rows split by whether the active project already has a snapshot on that date. */
export interface ConflictSplit {
  newRows: ResolvedImportRow[];
  conflictRows: ResolvedImportRow[];
}

/**
 * Stage 8. A conflict is nothing more than "this date is already taken"; what happens next is the
 * user's single policy choice, not a per-row judgement (`functional/07` § Same-date conflicts).
 */
export function classifyConflicts(
  rows: ResolvedImportRow[],
  existingDates: readonly DateString[],
): ConflictSplit {
  const taken = new Set<DateString>(existingDates);
  const newRows: ResolvedImportRow[] = [];
  const conflictRows: ResolvedImportRow[] = [];
  for (const row of rows) {
    if (taken.has(row.row.date)) conflictRows.push(row);
    else newRows.push(row);
  }
  return { newRows, conflictRows };
}

/**
 * Stage 9. Every existing snapshot that would SURVIVE the import must fit inside the imported
 * project range; the import never silently deletes one that would not
 * (`functional/07` § Applying project metadata).
 *
 * Under `skip` every existing snapshot survives. Under `replace` the conflicting ones are
 * replaced by imported rows — which stage 5 already proved are inside the range — so only the
 * non-conflicting remainder is judged. That is why the same file can block one policy and not the
 * other, and why the preview shows both.
 */
export function survivorRangeCheck(
  existingDates: readonly DateString[],
  importedDates: readonly DateString[],
  policy: ConflictPolicy,
  calendar: ProjectCalendar,
): DateString[] {
  const imported = new Set<DateString>(importedDates);
  const survivors =
    policy === 'replace' ? existingDates.filter((date) => !imported.has(date)) : [...existingDates];
  return snapshotsOutsideRange(survivors, calendar);
}
