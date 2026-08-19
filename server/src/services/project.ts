/**
 * The active-project use cases of `functional/02-accounts-projects-and-data.md` § Project setup
 * and § Editing the active project.
 *
 * One project per account is a database constraint (`projects.account_id` is `UNIQUE`), so this
 * module never has to search for "the current one": there is at most one row and it is found by
 * account id (`architecture/02-data-model.md` § Tables).
 *
 * No Fastify type appears here and no SQL is written here
 * (`architecture/05-server-runtime.md` § Layering rules).
 */

import {
  issuesFromZodError,
  projectInputSchema,
  snapshotsOutsideRange,
  type ProjectDto,
  type ProjectInput,
} from '@ravifi/shared';
import { DomainError } from '../lib/errors.js';
import { recomputeSchedule } from './reminder-hook.js';
import type { Deps } from '../types.js';

/**
 * A `PATCH /api/project` body: any subset of the three editable fields, still unvalidated. The
 * values are `unknown` because only {@link projectInputSchema} decides what a name, a start date
 * or a duration may be, and it is applied to the *merged* project below — a patch that omits a
 * field must not be judged against a schema that requires it.
 */
export interface ProjectPatchInput {
  name?: unknown;
  startDate?: unknown;
  durationDays?: unknown;
}

export interface ProjectService {
  /** The active project, or `no_active_project` when setup has not happened yet. */
  get(accountId: string): ProjectDto;
  /** `undefined` rather than a throw, for callers that only need to know whether one exists. */
  find(accountId: string): ProjectDto | undefined;
  create(accountId: string, input: ProjectInput): ProjectDto;
  update(accountId: string, patch: ProjectPatchInput): ProjectDto;
}

/**
 * The single place `no_active_project` is raised. Snapshot, portability and public use cases all
 * start from the account's project, so they share this resolver rather than each inventing a
 * "which project?" rule.
 */
export function requireActiveProject(deps: Deps, accountId: string): ProjectDto {
  const project = deps.repos.projects.findByAccountId(accountId);
  if (!project) throw new DomainError('no_active_project');
  return project;
}

/** `'name' in patch` is not enough: an explicit `undefined` is an absent field, not a clear. */
function provided(patch: ProjectPatchInput, key: keyof ProjectPatchInput): boolean {
  return patch[key] !== undefined;
}

export function createProjectService(deps: Deps): ProjectService {
  const { repos, withTransaction } = deps;

  /**
   * Validate a whole project with the shared schema — the single authority for accept/reject
   * (`architecture/03-shared-domain-core.md` § validation/). `PATCH` reaches this with the patch
   * already merged onto the stored row, so a partial body is judged as the project it would
   * produce and every issue is keyed by its API field name.
   */
  function validate(candidate: unknown): ProjectInput {
    const parsed = projectInputSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new DomainError('validation_failed', { fields: issuesFromZodError(parsed.error) });
    }
    return parsed.data;
  }

  /**
   * `functional/02` § Editing the active project: before accepting a changed start date or
   * duration, compute the proposed inclusive range and reject the change if any existing snapshot
   * date would fall outside it. The blocking dates travel in `details.blockingDates` so the UI can
   * name them (`architecture/04-api-contract.md` § Error envelope).
   *
   * Run inside the write transaction, so a snapshot cannot be inserted between the check and the
   * update.
   */
  function assertNoSnapshotsOutside(projectId: string, next: ProjectInput): void {
    const blockingDates = snapshotsOutsideRange(repos.snapshots.listDates(projectId), {
      startDate: next.startDate,
      durationDays: next.durationDays,
    });
    if (blockingDates.length > 0) {
      throw new DomainError('project_range_conflict', { details: { blockingDates } });
    }
  }

  return {
    get(accountId) {
      return requireActiveProject(deps, accountId);
    },

    find(accountId) {
      return repos.projects.findByAccountId(accountId);
    },

    create(accountId, input) {
      const next = validate(input);
      return withTransaction(() => {
        // The `UNIQUE` constraint would refuse the second row anyway; checking first turns a
        // SQLite error into the conflict the contract promises for `POST` on an account that
        // already has a project (`architecture/04-api-contract.md` § Project).
        if (repos.projects.findByAccountId(accountId)) {
          // `blockingDates` is always present on this code, so a client typed on
          // `ProjectRangeConflictDetails` never reads an absent field
          // (`architecture/04-api-contract.md` § Error envelope). Nothing blocks here: the
          // conflict is the existing project itself.
          throw new DomainError('project_range_conflict', {
            message: 'This account already has an active project.',
            details: { blockingDates: [] },
          });
        }
        const project = repos.projects.create(accountId, next);
        recomputeSchedule(deps, accountId);
        return project;
      });
    },

    update(accountId, patch) {
      return withTransaction(() => {
        const current = requireActiveProject(deps, accountId);
        const next = validate({
          name: provided(patch, 'name') ? patch.name : current.name,
          startDate: provided(patch, 'startDate') ? patch.startDate : current.startDate,
          durationDays: provided(patch, 'durationDays') ? patch.durationDays : current.durationDays,
        });

        // Changing only the name never touches snapshots or reminders, so it never consults them.
        const calendarChanged =
          next.startDate !== current.startDate || next.durationDays !== current.durationDays;
        if (calendarChanged) assertNoSnapshotsOutside(current.id, next);

        const updated = repos.projects.update(accountId, next);
        if (!updated) throw new DomainError('no_active_project');
        // Idempotent: a name-only edit recomputes the same dates, which is why calling it
        // unconditionally still satisfies "changing only the name does not alter reminder dates".
        recomputeSchedule(deps, accountId);
        return updated;
      });
    },
  };
}
