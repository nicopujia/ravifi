/**
 * The conflict classification stage (`architecture/08-import-export-pipeline.md` § Validation
 * stages): a pure function over dates, shared by the preview and the confirm phase.
 */

import type { DateString } from '@ravifi/shared';
import type { ResolvedImportRow } from './photos.js';

/** Valid rows split by whether the account already has a snapshot on that date. */
export interface ConflictSplit {
  newRows: ResolvedImportRow[];
  conflictRows: ResolvedImportRow[];
}

/**
 * A conflict is nothing more than "this date is already taken"; what happens next is the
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
