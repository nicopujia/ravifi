/**
 * Validation stage 7 — photo resolution (`architecture/08-import-export-pipeline.md`
 * § Validation stages).
 *
 * A photo reference is only as good as the payload behind it, so this stage answers three
 * questions per row and turns any "no" into a ROW-level issue: is the path safe, does the entry
 * exist, and does `sharp` actually decode it? A bare CSV answers the first question for every row
 * at once — there is no archive, so a non-blank reference cannot be honoured.
 */

import { posix } from 'node:path';
import type { CsvSnapshotRow, ImportRowIssue } from '@ravifi/shared';
import type { ProcessedImage } from '../types.js';
import type { ImportContainer, ImportKind } from './container.js';
import type { InvalidImportRow, ParsedSnapshotRow } from './rows.js';

/** Stable issue codes this stage produces; the client renders the sentences. */
export const PHOTO_ISSUE_CODES = {
  notSupportedInCsv: 'photo_not_supported_in_csv',
  pathUnsafe: 'photo_path_unsafe',
  entryMissing: 'photo_entry_missing',
  undecodable: 'photo_undecodable',
} as const;

const PHOTO_FIELD = 'photoFile';

function issue(code: string): ImportRowIssue {
  return { field: PHOTO_FIELD, code };
}

/** One accepted row with its photo payload resolved (or confirmed absent). */
export interface ResolvedImportRow {
  rowNumber: number;
  row: CsvSnapshotRow;
  photo: {
    entryName: string;
    /** The processed image, retained only when the caller is about to apply the import. */
    image: ProcessedImage | null;
  } | null;
}

export interface PhotoResolutionOptions {
  kind: ImportKind;
  container: ImportContainer;
  /** The server media processor; it throws for anything it cannot decode. */
  processImage(bytes: Buffer): Promise<ProcessedImage>;
  /**
   * Keep each processed image in memory for the apply step. `false` during preview, where the
   * decode is a pass/fail probe and holding hundreds of decoded photos would be pointless.
   */
  retainImages: boolean;
}

/**
 * A reference is safe when it stays inside the archive under every reading of it: no backslash
 * separators, no drive letter, no leading `/`, no `..` segment, and a normalized form that still
 * does not escape. Each of those is checked rather than trusting one canonicalisation, because
 * the whole class of traversal bugs is "the check and the later use disagreed about the path".
 */
export function isSafeArchivePath(reference: string): boolean {
  if (reference === '') return false;
  if (reference.includes('\\')) return false;
  if (reference.includes('\0')) return false;
  if (reference.startsWith('/')) return false;
  if (/^[A-Za-z]:/.test(reference)) return false;
  if (reference.split('/').includes('..')) return false;

  const normalized = posix.normalize(reference);
  if (posix.isAbsolute(normalized)) return false;
  if (normalized === '..' || normalized.startsWith('../')) return false;
  return true;
}

/**
 * Stage 7. Rows keep their order; a row that fails here joins the invalid list with the reason,
 * exactly like a row that failed field validation, so the preview presents one uniform list.
 */
export async function resolvePhotoReferences(
  rows: ParsedSnapshotRow[],
  options: PhotoResolutionOptions,
): Promise<{ valid: ResolvedImportRow[]; invalid: InvalidImportRow[] }> {
  const valid: ResolvedImportRow[] = [];
  const invalid: InvalidImportRow[] = [];

  for (const parsed of rows) {
    const reference = parsed.row.photoFile;

    if (reference === null) {
      // A photo-less snapshot is a first-class import result, never a placeholder image.
      valid.push({ rowNumber: parsed.rowNumber, row: parsed.row, photo: null });
      continue;
    }

    if (options.kind === 'csv') {
      invalid.push({
        rowNumber: parsed.rowNumber,
        issues: [issue(PHOTO_ISSUE_CODES.notSupportedInCsv)],
      });
      continue;
    }

    if (!isSafeArchivePath(reference)) {
      invalid.push({ rowNumber: parsed.rowNumber, issues: [issue(PHOTO_ISSUE_CODES.pathUnsafe)] });
      continue;
    }

    if (!options.container.hasEntry(reference)) {
      invalid.push({ rowNumber: parsed.rowNumber, issues: [issue(PHOTO_ISSUE_CODES.entryMissing)] });
      continue;
    }

    let image: ProcessedImage;
    try {
      image = await options.processImage(await options.container.readEntry(reference));
    } catch {
      invalid.push({ rowNumber: parsed.rowNumber, issues: [issue(PHOTO_ISSUE_CODES.undecodable)] });
      continue;
    }

    valid.push({
      rowNumber: parsed.rowNumber,
      row: parsed.row,
      photo: { entryName: reference, image: options.retainImages ? image : null },
    });
  }

  return { valid, invalid };
}
