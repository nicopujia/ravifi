/**
 * `snapshots` — the metric rows. Two encodings are load-bearing here
 * (`architecture/02-data-model.md` § Canonical value encodings):
 *
 * - **not tested is SQL `NULL`** and a tested zero is `0`; there is no sentinel, so a column is
 *   bound as `null` or as the number itself and never as `''` or `-1`;
 * - **weight is text**, stored and returned byte-for-byte, because the round-trip guarantee of
 *   `functional/07-import-export.md` § Round-trip requirement must hold for any decimal the user
 *   typed. Nothing here parses, rounds or re-formats it.
 */

import { photoUrl } from './photos.js';
import { requireRow, type PrepareFn } from './sql.js';
import type { DateString, SnapshotDto, SnapshotInput } from '@ravifi/shared';
import type { Clock, IdGenerator } from '../types.js';

interface SnapshotColumns {
  id: string;
  account_id: string;
  snapshot_date: string;
  weight_kg: string | null;
  pull_ups: number | null;
  push_ups: number | null;
  pistol_squats_left: number | null;
  pistol_squats_right: number | null;
  run_1km_seconds: number | null;
  notes_markdown: string | null;
  photo_id: string | null;
  created_at: string;
  updated_at: string;
  photo_width: number | null;
  photo_height: number | null;
}

/**
 * A whole snapshot as it is written: the API's `SnapshotInput` plus the photo link, which the
 * service resolves separately because the bytes are written before the row
 * (`architecture/07-photos-and-media.md` § Storage). Import is the only producer of `null`
 * (`functional/03-snapshots.md` § Snapshot fields and blank semantics).
 */
export interface SnapshotWriteInput extends SnapshotInput {
  photoId: string | null;
}

export interface SnapshotReplaceResult {
  snapshot: SnapshotDto;
  /**
   * The photo the replaced row referenced, if any. It becomes a candidate for the
   * commit-then-unlink step of `architecture/02` § Deletion mechanics.
   */
  replacedPhotoId: string | null;
}

export interface SnapshotsRepository {
  /** The complete list, newest first — `architecture/04-api-contract.md` § Snapshots. */
  listByAccount(accountId: string): SnapshotDto[];
  /** Oldest first; the order the CSV exporter writes rows in. */
  listByAccountAscending(accountId: string): SnapshotDto[];
  findById(accountId: string, snapshotId: string): SnapshotDto | undefined;
  findByDate(accountId: string, date: DateString): SnapshotDto | undefined;
  /** A taken date raises the raw `UNIQUE(account_id, snapshot_date)` error for the service. */
  create(accountId: string, input: SnapshotWriteInput): SnapshotDto;
  update(accountId: string, snapshotId: string, input: SnapshotWriteInput): SnapshotDto | undefined;
  deleteById(accountId: string, snapshotId: string): boolean;
  /** Every occupied date, ascending; the input to the shared range checks. */
  listDates(accountId: string): DateString[];
  /**
   * Delete-plus-insert for one date, the `replace` conflict policy of
   * `architecture/08-import-export-pipeline.md` § Atomic application. Full replacement semantics
   * — blanks overwriting values, photo removal — follow from the mechanism.
   */
  replaceForDate(accountId: string, input: SnapshotWriteInput): SnapshotReplaceResult;
  countByAccount(accountId: string): number;
}

const SELECT = `
  SELECT s.id, s.account_id, s.snapshot_date, s.weight_kg, s.pull_ups, s.push_ups,
         s.pistol_squats_left, s.pistol_squats_right, s.run_1km_seconds, s.notes_markdown,
         s.photo_id, s.created_at, s.updated_at,
         ph.width  AS photo_width,
         ph.height AS photo_height
    FROM snapshots s
    LEFT JOIN photos ph ON ph.id = s.photo_id
`;

export function toSnapshotDto(row: SnapshotColumns): SnapshotDto {
  const date: DateString = row.snapshot_date;
  return {
    id: row.id,
    date,
    weightKg: row.weight_kg,
    pullUps: row.pull_ups,
    pushUps: row.push_ups,
    pistolSquatsLeft: row.pistol_squats_left,
    pistolSquatsRight: row.pistol_squats_right,
    runSeconds: row.run_1km_seconds,
    notesMarkdown: row.notes_markdown,
    photo:
      row.photo_id !== null && row.photo_width !== null && row.photo_height !== null
        ? {
            id: row.photo_id,
            url: photoUrl(row.photo_id),
            width: row.photo_width,
            height: row.photo_height,
          }
        : null,
    updatedAt: row.updated_at,
  };
}

export function createSnapshotsRepository(
  prepare: PrepareFn,
  ids: IdGenerator,
  clock: Clock,
): SnapshotsRepository {
  function selectById(accountId: string, snapshotId: string): SnapshotDto | undefined {
    const row = prepare<SnapshotColumns>(
      `${SELECT} WHERE s.id = ? AND s.account_id = ?`,
    ).get(snapshotId, accountId);
    return row ? toSnapshotDto(row) : undefined;
  }

  function selectByDate(accountId: string, date: DateString): SnapshotDto | undefined {
    const row = prepare<SnapshotColumns>(
      `${SELECT} WHERE s.account_id = ? AND s.snapshot_date = ?`,
    ).get(accountId, date);
    return row ? toSnapshotDto(row) : undefined;
  }

  function insert(accountId: string, input: SnapshotWriteInput): SnapshotDto {
    const id = ids.ulid();
    const nowIso = clock.nowIso();
    prepare(
      `INSERT INTO snapshots
         (id, account_id, snapshot_date, weight_kg, pull_ups, push_ups,
          pistol_squats_left, pistol_squats_right, run_1km_seconds, notes_markdown,
          photo_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      accountId,
      input.date,
      input.weightKg,
      input.pullUps,
      input.pushUps,
      input.pistolSquatsLeft,
      input.pistolSquatsRight,
      input.runSeconds,
      input.notesMarkdown,
      input.photoId,
      nowIso,
      nowIso,
    );
    return requireRow(selectById(accountId, id), 'snapshot');
  }

  return {
    listByAccount(accountId) {
      return prepare<SnapshotColumns>(`${SELECT} WHERE s.account_id = ? ORDER BY s.snapshot_date DESC`)
        .all(accountId)
        .map(toSnapshotDto);
    },

    listByAccountAscending(accountId) {
      return prepare<SnapshotColumns>(`${SELECT} WHERE s.account_id = ? ORDER BY s.snapshot_date ASC`)
        .all(accountId)
        .map(toSnapshotDto);
    },

    findById(accountId, snapshotId) {
      return selectById(accountId, snapshotId);
    },

    findByDate(accountId, date) {
      return selectByDate(accountId, date);
    },

    create(accountId, input) {
      return insert(accountId, input);
    },

    update(accountId, snapshotId, input) {
      const changes = prepare(
        `UPDATE snapshots
            SET snapshot_date       = ?,
                weight_kg           = ?,
                pull_ups            = ?,
                push_ups            = ?,
                pistol_squats_left  = ?,
                pistol_squats_right = ?,
                run_1km_seconds     = ?,
                notes_markdown      = ?,
                photo_id            = ?,
                updated_at          = ?
          WHERE id = ? AND account_id = ?`,
      ).run(
        input.date,
        input.weightKg,
        input.pullUps,
        input.pushUps,
        input.pistolSquatsLeft,
        input.pistolSquatsRight,
        input.runSeconds,
        input.notesMarkdown,
        input.photoId,
        clock.nowIso(),
        snapshotId,
        accountId,
      ).changes;
      if (changes === 0) return undefined;
      return selectById(accountId, snapshotId);
    },

    deleteById(accountId, snapshotId) {
      return (
        prepare('DELETE FROM snapshots WHERE id = ? AND account_id = ?').run(snapshotId, accountId)
          .changes > 0
      );
    },

    listDates(accountId) {
      return prepare<{ snapshot_date: string }>(
        'SELECT snapshot_date FROM snapshots WHERE account_id = ? ORDER BY snapshot_date ASC',
      )
        .all(accountId)
        .map((row) => row.snapshot_date);
    },

    replaceForDate(accountId, input) {
      const existing = selectByDate(accountId, input.date);
      if (existing) {
        prepare('DELETE FROM snapshots WHERE id = ? AND account_id = ?').run(existing.id, accountId);
      }
      return {
        snapshot: insert(accountId, input),
        replacedPhotoId: existing?.photo?.id ?? null,
      };
    },

    countByAccount(accountId) {
      const row = prepare<{ total: number }>(
        'SELECT COUNT(*) AS total FROM snapshots WHERE account_id = ?',
      ).get(accountId);
      return row?.total ?? 0;
    },
  };
}
