/**
 * The export and import use cases (`functional/07-import-export.md`,
 * `architecture/08-import-export-pipeline.md`).
 *
 * This is where the transaction boundary and the filesystem ordering live. The `portability/`
 * adapter knows CSV and ZIP; the repositories know SQL; only this module knows that an import is
 * "write the photo files, then one transaction, then unlink what the transaction orphaned".
 */

import { createWriteStream } from 'node:fs';
import { mkdir, unlink } from 'node:fs/promises';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  type ConflictPolicy,
  type DateString,
  type ImportConfirmRequest,
  type ImportPreview,
  type ImportPreviewResponse,
  type ImportResult,
} from '@ravifi/shared';
import { DomainError } from '../lib/errors.js';
import { tmpUploadDir, tmpUploadPath } from '../lib/paths.js';
import {
  buildExportArchive,
  buildPreview,
  classifyConflicts,
  exportFilename,
  validateUpload,
  type ResolvedImportRow,
  type ValidatedImport,
} from '../portability/index.js';
import type { Deps, ProcessedImage } from '../types.js';
import type { SnapshotWriteInput } from '../repositories/index.js';

/** How long a staged upload stays confirmable (`architecture/08` § Import: two phases). */
export const STAGING_TTL_MS = 30 * 60 * 1000;

/** The upload as the route hands it over — a stream, with no Fastify type in sight. */
export interface ImportUpload {
  stream: NodeJS.ReadableStream;
  /** True once the multipart layer stopped reading at `maxImportBytes`. */
  truncated(): boolean;
}

export interface ExportArchive {
  filename: string;
  stream: NodeJS.ReadableStream;
}

export interface PortabilityService {
  exportArchive(accountId: string): Promise<ExportArchive>;
  preview(accountId: string, upload: ImportUpload): Promise<ImportPreviewResponse>;
  confirm(accountId: string, input: ImportConfirmRequest): Promise<ImportResult>;
}

/** Raised by the size guard below; translated to `payload_too_large` at the boundary. */
class UploadTooLargeError extends Error {}

const TOO_LARGE_CODES = new Set([
  'FST_REQ_FILE_TOO_LARGE',
  'FST_ERR_REQ_FILE_TOO_LARGE',
  'FST_ERR_CTP_BODY_TOO_LARGE',
]);

function isTooLarge(error: unknown): boolean {
  if (error instanceof UploadTooLargeError) return true;
  const code = (error as { code?: string } | null)?.code;
  return code !== undefined && TOO_LARGE_CODES.has(code);
}

/** Counts bytes inside the pipeline rather than on a `data` listener, which would drop chunks. */
function byteLimiter(limit: number): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      seen += chunk.length;
      if (seen > limit) callback(new UploadTooLargeError('upload exceeds the import size limit'));
      else callback(null, chunk);
    },
  });
}

async function removeQuietly(path: string): Promise<void> {
  await unlink(path).catch(() => undefined);
}

function fileInvalid(reason: string, details?: Record<string, unknown>): DomainError {
  return new DomainError('import_file_invalid', {
    details: { reason, ...(details ?? {}) },
  });
}

/** The imported row as the snapshots repository writes it; blanks stay `null`, never a sentinel. */
function toWriteInput(row: ResolvedImportRow, photoId: string | null): SnapshotWriteInput {
  return {
    date: row.row.date,
    weightKg: row.row.weightKg,
    pullUps: row.row.pullUps,
    pushUps: row.row.pushUps,
    pistolSquatsLeft: row.row.pistolSquatsLeft,
    pistolSquatsRight: row.row.pistolSquatsRight,
    runSeconds: row.row.runSeconds,
    notesMarkdown: row.row.notesMarkdown,
    photoId,
  };
}

export function createPortabilityService(deps: Deps): PortabilityService {
  const { repos, config, clock, ids, media } = deps;

  function processImage(bytes: Buffer): Promise<ProcessedImage> {
    return media.process(bytes);
  }

  async function stageUpload(uploadPath: string, upload: ImportUpload): Promise<void> {
    await mkdir(tmpUploadDir(config), { recursive: true });
    try {
      await pipeline(upload.stream, byteLimiter(config.maxImportBytes), createWriteStream(uploadPath));
    } catch (error) {
      await removeQuietly(uploadPath);
      if (isTooLarge(error)) throw new DomainError('payload_too_large');
      throw new DomainError('validation_failed', { message: 'The upload could not be read.' });
    }
    if (upload.truncated()) {
      await removeQuietly(uploadPath);
      throw new DomainError('payload_too_large');
    }
  }

  /**
   * Steps 1–5 of `architecture/08` § Atomic application. Filesystem writes cannot roll back, so
   * the order is the guarantee: files first (invisible without a row, and collectible by
   * `photo-gc`), then one transaction, then the unlink of what the transaction orphaned.
   */
  async function applyImport(
    accountId: string,
    validated: ValidatedImport,
    policy: ConflictPolicy,
    existingDates: readonly DateString[],
  ): Promise<ImportResult> {
    const { newRows, conflictRows } = classifyConflicts(validated.rows, existingDates);
    const rowsToWrite = policy === 'replace' ? [...newRows, ...conflictRows] : newRows;

    // Step 1: every referenced image is processed and written to its FINAL path before the
    // transaction opens. Heavy image work is deliberately outside the write lock.
    const photoIds = new Map<number, string>();
    const written: string[] = [];
    const images = new Map<string, ProcessedImage>();
    // Once the transaction commits, the files in `written` are referenced by rows and the rollback
    // path below must never touch them again.
    let committed = false;
    try {
      for (const row of rowsToWrite) {
        if (!row.photo) continue;
        const image = row.photo.image;
        if (!image) throw new Error('photo payload was not retained by the validation pass');
        const photoId = ids.ulid();
        await media.writeToStore(photoId, image);
        written.push(photoId);
        images.set(photoId, image);
        photoIds.set(row.rowNumber, photoId);
      }

      // Step 2: one `BEGIN IMMEDIATE` transaction for the photo rows, the inserts and the
      // replacements.
      const orphanedPhotoIds = deps.withTransaction(() => {
        for (const [photoId, image] of images) {
          repos.photos.create(accountId, {
            id: photoId,
            byteSize: image.byteSize,
            width: image.width,
            height: image.height,
            sha256: image.sha256,
          });
        }

        for (const row of newRows) {
          repos.snapshots.create(accountId, toWriteInput(row, photoIds.get(row.rowNumber) ?? null));
        }

        const orphaned: string[] = [];
        if (policy === 'replace') {
          for (const row of conflictRows) {
            // Delete-plus-insert, never a field-wise update: full replacement semantics — blanks
            // overwriting values, a blank `photo_file` removing the old photo — then follow from
            // the mechanism instead of from careful field handling.
            const { replacedPhotoId } = repos.snapshots.replaceForDate(
              accountId,
              toWriteInput(row, photoIds.get(row.rowNumber) ?? null),
            );
            if (replacedPhotoId && !repos.photos.isReferencedByAccount(accountId, replacedPhotoId)) {
              repos.photos.deleteById(accountId, replacedPhotoId);
              orphaned.push(replacedPhotoId);
            }
          }
        }

        return orphaned;
      });
      committed = true;

      // Step 4 (after commit): the replaced photos' files. A missing file is not an error.
      for (const photoId of orphanedPhotoIds) await media.unlink(photoId);

      return {
        imported: newRows.length,
        replaced: policy === 'replace' ? conflictRows.length : 0,
        conflictSkipped: policy === 'skip' ? conflictRows.length : 0,
        invalidSkipped: validated.invalidRows.length,
      };
    } catch (error) {
      // Only when nothing committed: the files written in step 1 then have no rows and must go
      // back. After the commit they are referenced, and a failure in step 4 must not
      // leave rows pointing at missing bytes (`architecture/08` § Atomic application).
      if (!committed) {
        for (const photoId of written) await media.unlink(photoId);
      }
      throw error;
    }
  }

  return {
    async exportArchive(accountId) {
      const account = repos.accounts.findById(accountId);
      if (!account) throw new DomainError('unauthenticated');

      const source = { snapshots: repos.snapshots.listByAccountAscending(accountId) };

      return {
        filename: exportFilename(account.username, clock.today('UTC')),
        stream: await buildExportArchive(source, (photoId) => media.pathFor(photoId)),
      };
    },

    async preview(accountId, upload) {
      // The staging id names the upload file, so it is minted before the bytes land and the row
      // that adopts it later carries the same id (`architecture/08` § Import).
      const stagingId = ids.ulid();
      const uploadPath = tmpUploadPath(config, stagingId);
      await stageUpload(uploadPath, upload);

      let outcome;
      try {
        outcome = await validateUpload({ uploadPath, processImage, retainImages: false });
      } catch (error) {
        await removeQuietly(uploadPath);
        throw error;
      }

      if (!outcome.ok) {
        // A file-level failure leaves no staging record at all: there is nothing to confirm.
        await removeQuietly(uploadPath);
        throw fileInvalid(outcome.failure.reason, outcome.failure.details);
      }

      const preview: ImportPreview = buildPreview(
        outcome.validated,
        repos.snapshots.listDates(accountId),
      );
      const expiresAt = new Date(clock.now().getTime() + STAGING_TTL_MS).toISOString();

      const staging = repos.importStagings.create(accountId, {
        id: stagingId,
        kind: outcome.validated.kind,
        uploadPath,
        preview,
        expiresAt,
      });

      return { stagingId: staging.id, expiresAt: staging.expiresAt, preview };
    },

    async confirm(accountId, input) {
      const staging = repos.importStagings.findActive(accountId, input.stagingId, clock.nowIso());
      if (!staging) throw new DomainError('import_staging_expired');

      // Re-run every stage against the stored upload: the journal may have changed since the
      // preview, and the stored preview is a projection for the UI, never the truth acted on.
      const outcome = await validateUpload({
        uploadPath: staging.uploadPath,
        processImage,
        retainImages: true,
      });

      if (!outcome.ok) {
        repos.importStagings.consume(accountId, staging.id);
        await removeQuietly(staging.uploadPath);
        throw fileInvalid(outcome.failure.reason, outcome.failure.details);
      }

      const result = await applyImport(
        accountId,
        outcome.validated,
        input.conflictPolicy,
        repos.snapshots.listDates(accountId),
      );

      repos.importStagings.consume(accountId, staging.id);
      await removeQuietly(staging.uploadPath);
      return result;
    },
  };
}
