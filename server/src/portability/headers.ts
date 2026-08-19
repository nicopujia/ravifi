/**
 * Validation stage 3 — headers (`architecture/08-import-export-pipeline.md` § Validation stages).
 *
 * Column identity is resolved by NAME, never by position: `resolveHeaders` in `@ravifi/shared` is
 * the only place that knows which names exist, and this module turns its verdict into the
 * name -> position map the row stages read records through. Unknown columns are dropped by never
 * being looked up.
 */

import { V1_COLUMN_NAMES, resolveHeaders } from '@ravifi/shared';
import type { PhysicalRow } from './decode.js';

/** Reads a physical row as a header-keyed record carrying exactly the Version 1 columns. */
export interface HeaderIndex {
  positionOf(column: string): number | undefined;
  toRecord(row: PhysicalRow): Record<string, string>;
}

export type HeaderResult =
  | { ok: true; index: HeaderIndex }
  | { ok: false; reason: string; details: string[] };

/**
 * Stage 3. A missing or duplicated Version 1 column is a file-level error; the shared resolver
 * decides which, and names the offending columns so the message can list them.
 */
export function resolveImportHeaders(header: PhysicalRow): HeaderResult {
  const verdict = resolveHeaders(header.values);
  if (!verdict.ok) return { ok: false, reason: verdict.code, details: verdict.details };

  const positions = new Map<string, number>();
  for (const name of V1_COLUMN_NAMES) {
    const position = header.values.indexOf(name);
    if (position >= 0) positions.set(name, position);
  }

  return {
    ok: true,
    index: {
      positionOf: (column) => positions.get(column),
      toRecord(row) {
        const record: Record<string, string> = {};
        for (const name of V1_COLUMN_NAMES) {
          const position = positions.get(name);
          // A row shorter than the header leaves its tail columns absent, which is exactly the
          // blank the codecs read as "not tested".
          record[name] = position === undefined ? '' : (row.values[position] ?? '');
        }
        return record;
      },
    },
  };
}
