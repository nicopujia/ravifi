/**
 * The ordered validation pipeline and the preview projection
 * (`architecture/08-import-export-pipeline.md` § Validation stages, § Preview and result shapes).
 *
 * One function runs the nine stages in order, and both phases of the import call it: the preview
 * to describe the file, the confirm to re-establish the truth it acts on. Confirmation never
 * trusts the stored preview — the project may have been edited in between — and running the very
 * same code is what keeps "what we showed" and "what we did" from diverging.
 */

import {
  CONFLICT_POLICIES,
  projectRange,
  type CsvProjectRow,
  type DateString,
  type ImportPreview,
  type ProjectCalendar,
  type ProjectDto,
  type ProjectRange,
} from '@ravifi/shared';
import type { ProcessedImage } from '../types.js';
import { openContainer, type ImportContainer, type ImportKind } from './container.js';
import { decodeCsv } from './decode.js';
import { resolveImportHeaders } from './headers.js';
import { resolvePhotoReferences, type ResolvedImportRow } from './photos.js';
import { classifyConflicts, survivorRangeCheck } from './conflicts.js';
import {
  extractProjectRow,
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
  project: CsvProjectRow;
  calendar: ProjectCalendar;
  range: ProjectRange;
  /** Snapshot rows seen, valid and invalid alike; the project row is not one of them. */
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

/** Runs stages 1–7 in order; stages 8 and 9 need the account's project and run per policy. */
export async function validateUpload(input: ValidationInput): Promise<ValidationOutcome> {
  const opened = await openContainer(input.uploadPath);
  if (!opened.ok) return failure(opened.reason);

  const container: ImportContainer = opened.container;
  try {
    const decoded = await decodeCsv(await container.openCsv());
    if (!decoded.ok) return failure(decoded.reason);

    const headers = resolveImportHeaders(decoded.header);
    if (!headers.ok) return failure(headers.reason, { columns: headers.details });

    const projectRow = extractProjectRow(decoded.rows, headers.index);
    if (!projectRow.ok) {
      return failure(projectRow.reason, projectRow.issues ? { issues: projectRow.issues } : undefined);
    }

    const calendar: ProjectCalendar = {
      startDate: projectRow.project.startDate,
      durationDays: projectRow.project.durationDays,
    };

    const parsed = validateSnapshotRows(projectRow.snapshotRows, headers.index, calendar);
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
        project: projectRow.project,
        calendar,
        range: projectRange(calendar),
        totalRows: projectRow.snapshotRows.length,
        rows: resolved.valid,
        invalidRows,
      },
    };
  } finally {
    await container.close();
  }
}

/** The three project fields confirmation would write onto an existing project. */
function projectChanges(
  imported: CsvProjectRow,
  existing: ProjectDto | null,
): ImportPreview['projectChanges'] {
  if (!existing) return [];
  const changes: ImportPreview['projectChanges'] = [];
  if (existing.name !== imported.projectName) {
    changes.push({ field: 'name', from: existing.name, to: imported.projectName });
  }
  if (existing.startDate !== imported.startDate) {
    changes.push({ field: 'startDate', from: existing.startDate, to: imported.startDate });
  }
  if (existing.durationDays !== imported.durationDays) {
    changes.push({
      field: 'durationDays',
      from: String(existing.durationDays),
      to: String(imported.durationDays),
    });
  }
  return changes;
}

/**
 * The preview of `architecture/08` § Preview and result shapes. Stage 9 is evaluated for BOTH
 * policies here: the user picks skip or replace *after* seeing the consequence of each, so the
 * blocked ones must be known before either is chosen.
 */
export function buildPreview(
  validated: ValidatedImport,
  existingProject: ProjectDto | null,
  existingDates: readonly DateString[],
): ImportPreview {
  const { newRows, conflictRows } = classifyConflicts(validated.rows, existingDates);
  const importedDates = validated.rows.map((row) => row.row.date);

  const blocking: ImportPreview['blocking'] = [];
  for (const policy of CONFLICT_POLICIES) {
    const blockingDates = survivorRangeCheck(
      existingDates,
      importedDates,
      policy,
      validated.calendar,
    );
    if (blockingDates.length > 0) {
      blocking.push({ policy, code: 'import_range_conflict', blockingDates });
    }
  }

  const photosPresent = validated.rows.filter((row) => row.photo !== null).length;

  return {
    kind: validated.kind,
    source: {
      projectName: validated.project.projectName,
      startDate: validated.project.startDate,
      endDate: validated.range.lastDate,
      durationDays: validated.project.durationDays,
    },
    projectChanges: projectChanges(validated.project, existingProject),
    counts: {
      totalRows: validated.totalRows,
      validRows: validated.rows.length,
      invalidRows: validated.invalidRows.length,
      newDates: newRows.length,
      conflicts: conflictRows.length,
      photosPresent,
      photosMissing: validated.rows.length - photosPresent,
    },
    blocking,
    invalidRows: validated.invalidRows.map((row) => ({
      rowNumber: row.rowNumber,
      issues: row.issues,
    })),
  };
}
