/**
 * Seed helpers (`architecture/13-testing-strategy.md` § Layer 2).
 *
 * They write rows directly rather than driving the HTTP API, so a test for one increment never
 * depends on another increment's routes already existing. Everything they write obeys the
 * encodings of `architecture/02-data-model.md`: ULID ids, `YYYY-MM-DD` dates, ISO instants, SQL
 * `NULL` for "not tested".
 */

import sharp from 'sharp';
import {
  CLIENT_HEADER,
  CLIENT_HEADER_VALUE,
  SESSION_COOKIE,
  projectRange,
  type DateString,
  type ProjectDto,
  type ProjectInput,
  type SnapshotDto,
  type SnapshotInput,
} from '@ravifi/shared';
import { hashPassword } from '../../src/lib/crypto.js';
import { mapAccountRow } from '../../src/lib/session-store.js';
import type { AccountRow, ProcessedImage } from '../../src/types.js';
import type { TestApp } from './app.js';

let counter = 0;

function nextSuffix(): string {
  counter += 1;
  return String(counter).padStart(3, '0');
}

export interface SeedAccountOptions {
  verified?: boolean;
  username?: string;
  email?: string;
  password?: string;
  profilePublic?: boolean;
}

export interface SeededAccount {
  id: string;
  username: string;
  email: string;
  password: string;
  sessionId: string;
  sessionToken: string;
  /** Ready-made `Cookie` header value. */
  cookie: string;
  account: AccountRow;
}

/** Headers for an authenticated mutating request: session cookie plus the mandatory CSRF header. */
export function signedInHeaders(account: SeededAccount): Record<string, string> {
  return {
    cookie: account.cookie,
    [CLIENT_HEADER]: CLIENT_HEADER_VALUE,
  };
}

export async function seedAccount(
  t: TestApp,
  options: SeedAccountOptions = {},
): Promise<SeededAccount> {
  const suffix = nextSuffix();
  const username = options.username ?? `tester${suffix}`;
  const email = options.email ?? `tester${suffix}@example.test`;
  const password = options.password ?? 'correct horse battery staple';
  const verified = options.verified ?? true;

  const id = t.deps.ids.ulid();
  const nowIso = t.deps.clock.nowIso();
  const passwordHash = await hashPassword(password);

  t.deps.db
    .prepare(
      `INSERT INTO accounts
         (id, username, username_lower, email, email_lower, password_hash,
          email_verified_at, profile_public, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      username,
      username.toLowerCase(),
      email,
      email.toLowerCase(),
      passwordHash,
      verified ? nowIso : null,
      options.profilePublic ? 1 : 0,
      nowIso,
      nowIso,
    );

  const session = t.app.sessions.create(id);
  const account = mapAccountRow(
    t.deps.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Parameters<
      typeof mapAccountRow
    >[0],
  );

  return {
    id,
    username,
    email,
    password,
    sessionId: session.id,
    sessionToken: session.token,
    cookie: `${SESSION_COOKIE}=${session.token}`,
    account,
  };
}

export async function seedProject(
  t: TestApp,
  accountId: string,
  options: Partial<ProjectInput> = {},
): Promise<ProjectDto> {
  const name = options.name ?? 'Ravifi 100';
  const startDate: DateString = options.startDate ?? '2025-01-01';
  const durationDays = options.durationDays ?? 100;

  const id = t.deps.ids.ulid();
  const nowIso = t.deps.clock.nowIso();
  t.deps.db
    .prepare(
      `INSERT INTO projects (id, account_id, name, start_date, duration_days, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, accountId, name, startDate, durationDays, nowIso, nowIso);

  const range = projectRange({ startDate, durationDays });
  return { id, name, startDate, durationDays, firstDate: range.firstDate, lastDate: range.lastDate };
}

async function storePhoto(t: TestApp, accountId: string): Promise<{ id: string; width: number; height: number }> {
  const bytes = await sharp({
    create: { width: 640, height: 480, channels: 3, background: { r: 40, g: 90, b: 140 } },
  })
    .jpeg({ quality: 85 })
    .toBuffer();

  const photoId = t.deps.ids.ulid();
  // The real media service: a seeded photo is the same canonical JPEG an upload produces.
  const image: ProcessedImage = await t.deps.media.process(bytes);
  await t.deps.media.writeToStore(photoId, image);

  t.deps.db
    .prepare(
      `INSERT INTO photos (id, account_id, byte_size, width, height, sha256, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      photoId,
      accountId,
      image.byteSize,
      image.width,
      image.height,
      image.sha256,
      t.deps.clock.nowIso(),
    );

  return { id: photoId, width: image.width, height: image.height };
}

export type SeedSnapshotOptions = { date: DateString; photo?: boolean } & Partial<SnapshotInput>;

export async function seedSnapshot(
  t: TestApp,
  accountId: string,
  options: SeedSnapshotOptions,
): Promise<SnapshotDto> {
  const project = t.deps.db
    .prepare('SELECT id FROM projects WHERE account_id = ?')
    .get(accountId) as { id: string } | undefined;
  if (!project) throw new Error('seedSnapshot: the account has no project; call seedProject first');

  const photo = options.photo ? await storePhoto(t, accountId) : null;
  const id = t.deps.ids.ulid();
  const nowIso = t.deps.clock.nowIso();

  const values = {
    weightKg: options.weightKg ?? null,
    pullUps: options.pullUps ?? null,
    pushUps: options.pushUps ?? null,
    pistolSquatsLeft: options.pistolSquatsLeft ?? null,
    pistolSquatsRight: options.pistolSquatsRight ?? null,
    runSeconds: options.runSeconds ?? null,
    notesMarkdown: options.notesMarkdown ?? null,
  };

  t.deps.db
    .prepare(
      `INSERT INTO snapshots
         (id, project_id, snapshot_date, weight_kg, pull_ups, push_ups,
          pistol_squats_left, pistol_squats_right, run_1km_seconds, notes_markdown,
          photo_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      project.id,
      options.date,
      values.weightKg,
      values.pullUps,
      values.pushUps,
      values.pistolSquatsLeft,
      values.pistolSquatsRight,
      values.runSeconds,
      values.notesMarkdown,
      photo?.id ?? null,
      nowIso,
      nowIso,
    );

  return {
    id,
    date: options.date,
    ...values,
    photo: photo
      ? { id: photo.id, url: `/api/photos/${photo.id}`, width: photo.width, height: photo.height }
      : null,
    updatedAt: nowIso,
  };
}
