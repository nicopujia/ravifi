/**
 * The ordered validation pipeline and the preview projection
 * (`architecture/08-import-export-pipeline.md` § Validation stages, § Preview and result shapes).
 *
 * One function runs the stages in order, and both phases of the import call it: the preview
 * to describe the file, the confirm to re-establish the truth it acts on. Confirmation never
 * trusts the stored preview — the journal may have changed in between — and running the very
 * same code is what keeps "what we showed" and "what we did" from diverging.
 */

import type { DateString, ImportPreview } from '@ravifi/shared';
import type { ProcessedImage } from '../types.js';
import { openContainer, type ImportContainer, type ImportKind } from './container.js';
import { decodeCsv } from './decode.js';
import { resolveImportHeaders } from './headers.js';
import { resolvePhotoReferences, type ResolvedImportRow } from './photos.js';
import { classifyConflicts } from './conflicts.js';
import {
  dropProjectRows,
  invalidateDuplicateDates,
  validateSnapshotRows,
  type InvalidImportRow,
} from './rows.js';

/** A file-level failure: the whole upload is rejected and no staging record is written. */
export interface ImportFileFailure {
  reason: string;
  details?: Record<string, unknown>;
}

/** Everything the apply step and the preview need, with the file already fully judged. */
export interface ValidatedImport {
  kind: ImportKind;
  /** Snapshot rows seen, valid and invalid alike; a skipped project row is not one of them. */
  totalRows: number;
  rows: ResolvedImportRow[];
  invalidRows: InvalidImportRow[];
}

export type ValidationOutcome =
  | { ok: true; validated: ValidatedImport }
  | { ok: false; failure: ImportFileFailure };

export interface ValidationInput {
  uploadPath: string;
  processImage(bytes: Buffer): Promise<ProcessedImage>;
  /** `true` at confirm time, so the apply step reuses the images this pass already decoded. */
  retainImages: boolean;
}

function failure(reason: string, details?: Record<string, unknown>): ValidationOutcome {
  return { ok: false, failure: details ? { reason, details } : { reason } };
}

/** Runs every stage that needs only the file; conflicts need the account's dates and come later. */
export async function validateUpload(input: ValidationInput): Promise<ValidationOutcome> {
  const opened = await openContainer(input.uploadPath);
  if (!opened.ok) return failure(opened.reason);

  const container: ImportContainer = opened.container;
  try {
    const decoded = await decodeCsv(await container.openCsv());
    if (!decoded.ok) return failure(decoded.reason);

    const headers = resolveImportHeaders(decoded.header);
    if (!headers.ok) return failure(headers.reason, { columns: headers.details });

    const snapshotRows = dropProjectRows(decoded.rows, headers.index);
    const parsed = validateSnapshotRows(snapshotRows, headers.index);
    const deduplicated = invalidateDuplicateDates(parsed.valid);
    const resolved = await resolvePhotoReferences(deduplicated.valid, {
      kind: container.kind,
      container,
      processImage: input.processImage,
      retainImages: input.retainImages,
    });

    const invalidRows = [...parsed.invalid, ...deduplicated.invalid, ...resolved.invalid].sort(
      (a, b) => a.rowNumber - b.rowNumber,
    );

    return {
      ok: true,
      validated: {
        kind: container.kind,
        totalRows: snapshotRows.length,
        rows: resolved.valid,
        invalidRows,
      },
    };
  } finally {
    await container.close();
  }
}

/** The preview of `architecture/08` § Preview and result shapes. */
export function buildPreview(
  validated: ValidatedImport,
  existingDates: readonly DateString[],
): ImportPreview {
  const { newRows, conflictRows } = classifyConflicts(validated.rows, existingDates);
  const photosPresent = validated.rows.filter((row) => row.photo !== null).length;

  return {
    kind: validated.kind,
    counts: {
      totalRows: validated.totalRows,
      validRows: validated.rows.length,
      invalidRows: validated.invalidRows.length,
      newDates: newRows.length,
      conflicts: conflictRows.length,
      photosPresent,
      photosMissing: validated.rows.length - photosPresent,
    },
    invalidRows: validated.invalidRows.map((row) => ({
      rowNumber: row.rowNumber,
      issues: row.issues,
    })),
  };
}
