/**
 * `import_stagings` — the staging record that links `POST /api/import/preview` to
 * `POST /api/import/confirm` (`architecture/08-import-export-pipeline.md` § Import).
 *
 * The stored preview is a projection for the UI, never the truth confirmation acts on:
 * confirmation re-runs the validation stages against the stored upload.
 */

import { requireRow, type PrepareFn } from './sql.js';
import type { ImportPreview } from '@ravifi/shared';
import type { Clock, IdGenerator } from '../types.js';

export type ImportStagingKind = 'csv' | 'zip';

interface ImportStagingColumns {
  id: string;
  account_id: string;
  kind: ImportStagingKind;
  upload_path: string;
  preview_json: string;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
}

export interface ImportStagingRecord {
  id: string;
  accountId: string;
  kind: ImportStagingKind;
  /** Absolute path under `tmp/uploads`, derived from the staging id by `lib/paths.ts`. */
  uploadPath: string;
  preview: ImportPreview;
  createdAt: string;
  expiresAt: string;
  consumedAt: string | null;
}

export interface ImportStagingCreateInput {
  /**
   * Supplied when the upload was streamed to `tmp/uploads/<stagingId>` before the row existed,
   * which is the normal order (`architecture/08` § Import). Omit it and one is generated here.
   */
  id?: string;
  kind: ImportStagingKind;
  uploadPath: string;
  preview: ImportPreview;
  expiresAt: string;
}

export interface ImportStagingsRepository {
  create(accountId: string, input: ImportStagingCreateInput): ImportStagingRecord;
  /** Unconsumed and unexpired, for this account only; anything else is `import_staging_expired`. */
  findActive(accountId: string, stagingId: string, nowIso: string): ImportStagingRecord | undefined;
  /** Stamps `consumed_at`; `false` when already consumed or not this account's. */
  consume(accountId: string, stagingId: string): boolean;
  deleteById(accountId: string, stagingId: string): boolean;
  /**
   * Every staged upload path this account still owns, for the deletion flow of
   * `architecture/10-security-and-privacy.md` § Account deletion: the rows cascade with the
   * account, so their paths are collected before the commit and the files unlinked after it.
   */
  listUploadPathsByAccount(accountId: string): string[];
  /**
   * Expired or already consumed rows, for the `expired-cleanup` job: it needs the `uploadPath` of
   * each before deleting the rows so the staged files can be unlinked afterwards
   * (`architecture/02-data-model.md` § Deletion mechanics).
   */
  listExpired(nowIso: string): ImportStagingRecord[];
  deleteExpired(nowIso: string): number;
}

const COLUMNS = `id, account_id, kind, upload_path, preview_json,
                 created_at, expires_at, consumed_at`;

export function toImportStagingRecord(row: ImportStagingColumns): ImportStagingRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    kind: row.kind,
    uploadPath: row.upload_path,
    preview: JSON.parse(row.preview_json) as ImportPreview,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
  };
}

export function createImportStagingsRepository(
  prepare: PrepareFn,
  ids: IdGenerator,
  clock: Clock,
): ImportStagingsRepository {
  return {
    create(accountId, input) {
      const id = input.id ?? ids.ulid();
      prepare(
        `INSERT INTO import_stagings
           (id, account_id, kind, upload_path, preview_json, created_at, expires_at, consumed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
      ).run(
        id,
        accountId,
        input.kind,
        input.uploadPath,
        JSON.stringify(input.preview),
        clock.nowIso(),
        input.expiresAt,
      );
      const row = prepare<ImportStagingColumns>(
        `SELECT ${COLUMNS} FROM import_stagings WHERE id = ? AND account_id = ?`,
      ).get(id, accountId);
      return toImportStagingRecord(requireRow(row, 'import staging'));
    },

    findActive(accountId, stagingId, nowIso) {
      const row = prepare<ImportStagingColumns>(
        `SELECT ${COLUMNS}
           FROM import_stagings
          WHERE id = ? AND account_id = ? AND consumed_at IS NULL AND expires_at > ?`,
      ).get(stagingId, accountId, nowIso);
      return row ? toImportStagingRecord(row) : undefined;
    },

    consume(accountId, stagingId) {
      return (
        prepare(
          `UPDATE import_stagings
              SET consumed_at = ?
            WHERE id = ? AND account_id = ? AND consumed_at IS NULL`,
        ).run(clock.nowIso(), stagingId, accountId).changes > 0
      );
    },

    deleteById(accountId, stagingId) {
      return (
        prepare('DELETE FROM import_stagings WHERE id = ? AND account_id = ?').run(
          stagingId,
          accountId,
        ).changes > 0
      );
    },

    listUploadPathsByAccount(accountId) {
      return prepare<{ upload_path: string }>(
        'SELECT upload_path FROM import_stagings WHERE account_id = ? ORDER BY created_at ASC',
      )
        .all(accountId)
        .map((row) => row.upload_path);
    },

    listExpired(nowIso) {
      return prepare<ImportStagingColumns>(
        `SELECT ${COLUMNS}
           FROM import_stagings
          WHERE expires_at <= ? OR consumed_at IS NOT NULL
          ORDER BY created_at ASC`,
      )
        .all(nowIso)
        .map(toImportStagingRecord);
    },

    deleteExpired(nowIso) {
      return prepare(
        'DELETE FROM import_stagings WHERE expires_at <= ? OR consumed_at IS NOT NULL',
      ).run(nowIso).changes;
    },
  };
}
