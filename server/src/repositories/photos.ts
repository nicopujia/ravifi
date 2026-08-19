/**
 * `photos` — metadata rows only; the bytes live on the filesystem and are addressed by id
 * (`architecture/07-photos-and-media.md` § Storage).
 */

import { requireRow, type PrepareFn } from './sql.js';
import type { PhotoDto } from '@ravifi/shared';
import type { Clock, IdGenerator } from '../types.js';

interface PhotoColumns {
  id: string;
  account_id: string;
  byte_size: number;
  width: number;
  height: number;
  sha256: string;
  created_at: string;
}

export interface PhotoRecord {
  id: string;
  accountId: string;
  byteSize: number;
  width: number;
  height: number;
  sha256: string;
  createdAt: string;
}

export interface PhotoCreateInput {
  /**
   * Supplied when the bytes were written first: the write protocol renames the processed file
   * into `photoPath(id)` before the row is inserted (`architecture/07` § Storage), so the id
   * already exists by then. Omit it and one is generated here.
   */
  id?: string;
  byteSize: number;
  width: number;
  height: number;
  sha256: string;
}

/** The single media URL space of `architecture/04-api-contract.md` § Media. */
export function photoUrl(photoId: string): string {
  return `/api/photos/${photoId}`;
}

/** `width`/`height` travel to the client so it can reserve an aspect-ratio box before load. */
export function toPhotoDto(photo: { id: string; width: number; height: number }): PhotoDto {
  return { id: photo.id, url: photoUrl(photo.id), width: photo.width, height: photo.height };
}

export function toPhotoRecord(row: PhotoColumns): PhotoRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    byteSize: row.byte_size,
    width: row.width,
    height: row.height,
    sha256: row.sha256,
    createdAt: row.created_at,
  };
}

export interface PhotosRepository {
  create(accountId: string, input: PhotoCreateInput): PhotoRecord;
  findById(accountId: string, photoId: string): PhotoRecord | undefined;
  /**
   * The scoping resolver for `GET /api/photos/:photoId`, which carries no account in its URL.
   * It returns an opaque owner id and nothing else; every subsequent read is scoped by it, which
   * is what keeps the three-step authorization of `architecture/07` § Serving and authorization
   * expressible without an unscoped row read.
   */
  findOwnerAccountId(photoId: string): string | undefined;
  /** True when a snapshot of the account's project still references the photo. */
  isReferencedByAccount(accountId: string, photoId: string): boolean;
  /** Photo ids referenced by the project's snapshots, oldest snapshot date first. */
  findIdsForProject(projectId: string): string[];
  /** Every photo the account owns, referenced or not; the account-deletion unlink list. */
  listIdsByAccount(accountId: string): string[];
  /**
   * Rows no snapshot references that are older than `olderThanIso`. Global by nature: it serves
   * the `photo-gc` job of `architecture/05-server-runtime.md` § Background jobs, which has no
   * account to scope to and deletes strictly by id afterwards.
   */
  listUnreferenced(olderThanIso: string): PhotoRecord[];
  deleteById(accountId: string, photoId: string): boolean;
}

const COLUMNS = 'id, account_id, byte_size, width, height, sha256, created_at';

export function createPhotosRepository(
  prepare: PrepareFn,
  ids: IdGenerator,
  clock: Clock,
): PhotosRepository {
  return {
    create(accountId, input) {
      const id = input.id ?? ids.ulid();
      prepare(
        `INSERT INTO photos (id, account_id, byte_size, width, height, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, accountId, input.byteSize, input.width, input.height, input.sha256, clock.nowIso());
      const row = prepare<PhotoColumns>(
        `SELECT ${COLUMNS} FROM photos WHERE id = ? AND account_id = ?`,
      ).get(id, accountId);
      return toPhotoRecord(requireRow(row, 'photo'));
    },

    findById(accountId, photoId) {
      const row = prepare<PhotoColumns>(
        `SELECT ${COLUMNS} FROM photos WHERE id = ? AND account_id = ?`,
      ).get(photoId, accountId);
      return row ? toPhotoRecord(row) : undefined;
    },

    findOwnerAccountId(photoId) {
      const row = prepare<{ account_id: string }>(
        'SELECT account_id FROM photos WHERE id = ?',
      ).get(photoId);
      return row?.account_id;
    },

    isReferencedByAccount(accountId, photoId) {
      const row = prepare<{ found: number }>(
        `SELECT 1 AS found
           FROM snapshots s
           JOIN projects p ON p.id = s.project_id
          WHERE s.photo_id = ? AND p.account_id = ?
          LIMIT 1`,
      ).get(photoId, accountId);
      return row !== undefined;
    },

    findIdsForProject(projectId) {
      return prepare<{ photo_id: string }>(
        `SELECT photo_id
           FROM snapshots
          WHERE project_id = ? AND photo_id IS NOT NULL
          ORDER BY snapshot_date ASC`,
      )
        .all(projectId)
        .map((row) => row.photo_id);
    },

    listIdsByAccount(accountId) {
      return prepare<{ id: string }>(
        'SELECT id FROM photos WHERE account_id = ? ORDER BY created_at ASC',
      )
        .all(accountId)
        .map((row) => row.id);
    },

    listUnreferenced(olderThanIso) {
      return prepare<PhotoColumns>(
        `SELECT ${COLUMNS}
           FROM photos p
          WHERE p.created_at < ?
            AND NOT EXISTS (SELECT 1 FROM snapshots s WHERE s.photo_id = p.id)
          ORDER BY p.created_at ASC`,
      )
        .all(olderThanIso)
        .map(toPhotoRecord);
    },

    deleteById(accountId, photoId) {
      return (
        prepare('DELETE FROM photos WHERE id = ? AND account_id = ?').run(photoId, accountId)
          .changes > 0
      );
    },
  };
}
