/**
 * Data access layer (`architecture/05-server-runtime.md` § Layering rules).
 *
 * One module per table group, each a factory over prepared statements. Two rules hold everywhere
 * below this file:
 *
 * 1. **Row <-> DTO mapping happens here and nowhere else.** `snake_case` columns become
 *    `camelCase` fields, `INTEGER` 0/1 becomes a real boolean, `preview_json` becomes an object,
 *    and weight stays the canonical decimal *string* it was written as. No `snake_case` name
 *    reaches a service, a route or a payload (`architecture/01` § Naming conventions).
 * 2. **Every account-owned read and write is account-scoped in SQL.** The first parameter is the
 *    owning `accountId`, or a `projectId`/`subscriptionId` the caller has already resolved from
 *    one, and it appears in the `WHERE` clause. That is what makes another account's row return
 *    `undefined` rather than a `403` (`architecture/10-security-and-privacy.md` § Authorization
 *    enforcement points). The only exceptions are the three credential/scoping resolvers —
 *    `sessions.findByTokenHash`, `tokens.findByHash`, `photos.findOwnerAccountId` — and the two
 *    background-job sweeps, which have no account to scope to and are named for their job.
 *
 * No transaction is opened here: services own the boundaries. No `DomainError` is thrown here
 * either — in particular a `UNIQUE` violation surfaces as the raw SQLite error, because only the
 * service knows whether it means `username_taken`, `email_taken` or `snapshot_date_conflict`.
 */

import type Database from 'better-sqlite3';
import { createAccountsRepository } from './accounts.js';
import { createAccountTokensRepository } from './tokens.js';
import { createImportStagingsRepository } from './import-stagings.js';
import { createPhotosRepository } from './photos.js';
import { createProjectsRepository } from './projects.js';
import { createPushSubscriptionsRepository } from './push-subscriptions.js';
import { createReminderScheduleRepository } from './reminder-schedule.js';
import { createSessionsRepository } from './sessions.js';
import { createSnapshotsRepository } from './snapshots.js';
import { createPrepare } from './sql.js';
import type { AccountsRepository } from './accounts.js';
import type { AccountTokensRepository } from './tokens.js';
import type { ImportStagingsRepository } from './import-stagings.js';
import type { PhotosRepository } from './photos.js';
import type { ProjectsRepository } from './projects.js';
import type { PushSubscriptionsRepository } from './push-subscriptions.js';
import type { ReminderScheduleRepository } from './reminder-schedule.js';
import type { SessionsRepository } from './sessions.js';
import type { SnapshotsRepository } from './snapshots.js';
import type { Clock, IdGenerator } from '../types.js';

export interface Repositories {
  accounts: AccountsRepository;
  projects: ProjectsRepository;
  snapshots: SnapshotsRepository;
  photos: PhotosRepository;
  sessions: SessionsRepository;
  tokens: AccountTokensRepository;
  pushSubscriptions: PushSubscriptionsRepository;
  reminderSchedule: ReminderScheduleRepository;
  importStagings: ImportStagingsRepository;
}

export function createRepositories(
  db: Database.Database,
  ids: IdGenerator,
  clock: Clock,
): Repositories {
  // One statement cache for the whole layer, so a statement is compiled at most once per process.
  const prepare = createPrepare(db);
  return {
    accounts: createAccountsRepository(prepare, ids, clock),
    projects: createProjectsRepository(prepare, ids, clock),
    snapshots: createSnapshotsRepository(prepare, ids, clock),
    photos: createPhotosRepository(prepare, ids, clock),
    sessions: createSessionsRepository(prepare, ids, clock),
    tokens: createAccountTokensRepository(prepare, ids, clock),
    pushSubscriptions: createPushSubscriptionsRepository(prepare, ids, clock),
    reminderSchedule: createReminderScheduleRepository(prepare, ids, clock),
    importStagings: createImportStagingsRepository(prepare, ids, clock),
  };
}

/* The mappers and record shapes the layers above program against. */

export { photoUrl, toPhotoDto, toPhotoRecord } from './photos.js';
export { toProjectDto } from './projects.js';
export { toSnapshotDto } from './snapshots.js';
export { toSessionRecord } from './sessions.js';
export { toAccountTokenRecord } from './tokens.js';
export { toPushSubscriptionDto, toPushSubscriptionRecord } from './push-subscriptions.js';
export { toReminderScheduleRecord } from './reminder-schedule.js';
export { toImportStagingRecord } from './import-stagings.js';

export type { AccountCreateInput, AccountsRepository } from './accounts.js';
export type { ProjectPatch, ProjectsRepository } from './projects.js';
export type {
  SnapshotReplaceResult,
  SnapshotWriteInput,
  SnapshotsRepository,
} from './snapshots.js';
export type { PhotoCreateInput, PhotoRecord, PhotosRepository } from './photos.js';
export type { SessionCreateInput, SessionRecord, SessionsRepository } from './sessions.js';
export type {
  AccountTokenCreateInput,
  AccountTokenPurpose,
  AccountTokenRecord,
  AccountTokensRepository,
} from './tokens.js';
export type {
  PushSubscriptionPatch,
  PushSubscriptionRecord,
  PushSubscriptionUpsertInput,
  PushSubscriptionsRepository,
} from './push-subscriptions.js';
export type {
  DueReminder,
  ReminderScheduleRecord,
  ReminderScheduleRepository,
  ReminderState,
  ReminderStatePatch,
  ReminderUpsertInput,
} from './reminder-schedule.js';
export type {
  ImportStagingCreateInput,
  ImportStagingKind,
  ImportStagingRecord,
  ImportStagingsRepository,
} from './import-stagings.js';
export type { PrepareFn, Prepared, SqlValue } from './sql.js';
