/**
 * `projects` — one row per account (`account_id` is `UNIQUE`, so the single-active-project rule
 * of `functional/02-accounts-projects-and-data.md` § Project setup is a database constraint).
 */

import { projectRange, type DateString, type ProjectDto, type ProjectInput } from '@ravifi/shared';
import { optional, requireRow, type PrepareFn } from './sql.js';
import type { Clock, IdGenerator } from '../types.js';

interface ProjectColumns {
  id: string;
  account_id: string;
  name: string;
  start_date: string;
  duration_days: number;
  created_at: string;
  updated_at: string;
}

/** Any subset of the three editable fields (`architecture/04-api-contract.md` § Project). */
export type ProjectPatch = Partial<ProjectInput>;

export interface ProjectsRepository {
  /** A second project for the same account raises the raw `UNIQUE` error; the service maps it. */
  create(accountId: string, input: ProjectInput): ProjectDto;
  findByAccountId(accountId: string): ProjectDto | undefined;
  update(accountId: string, patch: ProjectPatch): ProjectDto | undefined;
  deleteByAccountId(accountId: string): boolean;
}

const COLUMNS = 'id, account_id, name, start_date, duration_days, created_at, updated_at';

/**
 * `firstDate`/`lastDate` are derived by the shared calendar module, never stored: derived
 * project-day values are computed, not serialized (`architecture/04` § Project).
 */
export function toProjectDto(row: ProjectColumns): ProjectDto {
  const startDate: DateString = row.start_date;
  const range = projectRange({ startDate, durationDays: row.duration_days });
  return {
    id: row.id,
    name: row.name,
    startDate,
    durationDays: row.duration_days,
    firstDate: range.firstDate,
    lastDate: range.lastDate,
  };
}

export function createProjectsRepository(
  prepare: PrepareFn,
  ids: IdGenerator,
  clock: Clock,
): ProjectsRepository {
  function selectByAccount(accountId: string): ProjectDto | undefined {
    const row = prepare<ProjectColumns>(
      `SELECT ${COLUMNS} FROM projects WHERE account_id = ?`,
    ).get(accountId);
    return row ? toProjectDto(row) : undefined;
  }

  return {
    create(accountId, input) {
      const id = ids.ulid();
      const nowIso = clock.nowIso();
      prepare(
        `INSERT INTO projects (id, account_id, name, start_date, duration_days, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, accountId, input.name, input.startDate, input.durationDays, nowIso, nowIso);
      return requireRow(selectByAccount(accountId), 'project');
    },

    findByAccountId(accountId) {
      return selectByAccount(accountId);
    },

    update(accountId, patch) {
      prepare(
        `UPDATE projects
            SET name          = COALESCE(?, name),
                start_date    = COALESCE(?, start_date),
                duration_days = COALESCE(?, duration_days),
                updated_at    = ?
          WHERE account_id = ?`,
      ).run(
        optional(patch.name),
        optional(patch.startDate),
        optional(patch.durationDays),
        clock.nowIso(),
        accountId,
      );
      return selectByAccount(accountId);
    },

    deleteByAccountId(accountId) {
      return prepare('DELETE FROM projects WHERE account_id = ?').run(accountId).changes > 0;
    },
  };
}
