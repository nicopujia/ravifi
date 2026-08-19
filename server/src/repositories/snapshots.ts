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
  project_id: string;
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
  listByProject(projectId: string): SnapshotDto[];
  /** Oldest first; the order the CSV exporter writes rows in. */
  listByProjectAscending(projectId: string): SnapshotDto[];
  findById(accountId: string, snapshotId: string): SnapshotDto | undefined;
  findByDate(projectId: string, date: DateString): SnapshotDto | undefined;
  /** A taken date raises the raw `UNIQUE(project_id, snapshot_date)` error for the service. */
  create(projectId: string, input: SnapshotWriteInput): SnapshotDto;
  update(projectId: string, snapshotId: string, input: SnapshotWriteInput): SnapshotDto | undefined;
  deleteById(projectId: string, snapshotId: string): boolean;
  /** Every occupied date, ascending; the input to the shared range checks. */
  listDates(projectId: string): DateString[];
  /**
   * Delete-plus-insert for one date, the `replace` conflict policy of
   * `architecture/08-import-export-pipeline.md` § Atomic application. Full replacement semantics
   * — blanks overwriting values, photo removal — follow from the mechanism.
   */
  replaceForDate(projectId: string, input: SnapshotWriteInput): SnapshotReplaceResult;
  countByProject(projectId: string): number;
}

const SELECT = `
  SELECT s.id, s.project_id, s.snapshot_date, s.weight_kg, s.pull_ups, s.push_ups,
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
  function selectById(projectId: string, snapshotId: string): SnapshotDto | undefined {
    const row = prepare<SnapshotColumns>(
      `${SELECT} WHERE s.id = ? AND s.project_id = ?`,
    ).get(snapshotId, projectId);
    return row ? toSnapshotDto(row) : undefined;
  }

  function selectByDate(projectId: string, date: DateString): SnapshotDto | undefined {
    const row = prepare<SnapshotColumns>(
      `${SELECT} WHERE s.project_id = ? AND s.snapshot_date = ?`,
    ).get(projectId, date);
    return row ? toSnapshotDto(row) : undefined;
  }

  function insert(projectId: string, input: SnapshotWriteInput): SnapshotDto {
    const id = ids.ulid();
    const nowIso = clock.nowIso();
    prepare(
      `INSERT INTO snapshots
         (id, project_id, snapshot_date, weight_kg, pull_ups, push_ups,
          pistol_squats_left, pistol_squats_right, run_1km_seconds, notes_markdown,
          photo_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      projectId,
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
    return requireRow(selectById(projectId, id), 'snapshot');
  }

  return {
    listByProject(projectId) {
      return prepare<SnapshotColumns>(`${SELECT} WHERE s.project_id = ? ORDER BY s.snapshot_date DESC`)
        .all(projectId)
        .map(toSnapshotDto);
    },

    listByProjectAscending(projectId) {
      return prepare<SnapshotColumns>(`${SELECT} WHERE s.project_id = ? ORDER BY s.snapshot_date ASC`)
        .all(projectId)
        .map(toSnapshotDto);
    },

    findById(accountId, snapshotId) {
      const row = prepare<SnapshotColumns>(
        `${SELECT} JOIN projects pr ON pr.id = s.project_id
          WHERE s.id = ? AND pr.account_id = ?`,
      ).get(snapshotId, accountId);
      return row ? toSnapshotDto(row) : undefined;
    },

    findByDate(projectId, date) {
      return selectByDate(projectId, date);
    },

    create(projectId, input) {
      return insert(projectId, input);
    },

    update(projectId, snapshotId, input) {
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
          WHERE id = ? AND project_id = ?`,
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
        projectId,
      ).changes;
      if (changes === 0) return undefined;
      return selectById(projectId, snapshotId);
    },

    deleteById(projectId, snapshotId) {
      return (
        prepare('DELETE FROM snapshots WHERE id = ? AND project_id = ?').run(snapshotId, projectId)
          .changes > 0
      );
    },

    listDates(projectId) {
      return prepare<{ snapshot_date: string }>(
        'SELECT snapshot_date FROM snapshots WHERE project_id = ? ORDER BY snapshot_date ASC',
      )
        .all(projectId)
        .map((row) => row.snapshot_date);
    },

    replaceForDate(projectId, input) {
      const existing = selectByDate(projectId, input.date);
      if (existing) {
        prepare('DELETE FROM snapshots WHERE id = ? AND project_id = ?').run(existing.id, projectId);
      }
      return {
        snapshot: insert(projectId, input),
        replacedPhotoId: existing?.photo?.id ?? null,
      };
    },

    countByProject(projectId) {
      const row = prepare<{ total: number }>(
        'SELECT COUNT(*) AS total FROM snapshots WHERE project_id = ?',
      ).get(projectId);
      return row?.total ?? 0;
    },
  };
}
