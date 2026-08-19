/**
 * The data-access layer of `architecture/05-server-runtime.md` § Layering rules.
 *
 * These tests are about the two things only this layer can get wrong: the canonical encodings of
 * `architecture/02-data-model.md` § Canonical value encodings (null vs a tested zero, weight as
 * exact text, 0/1 vs booleans, camelCase out) and account scoping in SQL
 * (`architecture/10-security-and-privacy.md` § Authorization enforcement points).
 */

import { afterEach, describe, expect, it } from 'vitest';
import type { ImportPreview } from '@ravifi/shared';
import type { SnapshotWriteInput } from '../src/repositories/index.js';
import { createTestApp, seedAccount, seedProject, seedSnapshot, type TestApp } from './helpers/index.js';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (cleanup) await cleanup();
  }
});

async function makeApp(): Promise<TestApp> {
  const t = await createTestApp();
  cleanups.push(() => t.cleanup());
  return t;
}

/** A snapshot whose every metric is "not tested"; the caller overrides what it wants filled. */
function blankSnapshot(overrides: Partial<SnapshotWriteInput> = {}): SnapshotWriteInput {
  return {
    date: '2025-01-10',
    weightKg: null,
    pullUps: null,
    pushUps: null,
    pistolSquatsLeft: null,
    pistolSquatsRight: null,
    runSeconds: null,
    notesMarkdown: null,
    photoId: null,
    ...overrides,
  };
}

function samplePreview(): ImportPreview {
  return {
    kind: 'csv',
    source: {
      projectName: 'Ravifi 100',
      startDate: '2025-01-01',
      endDate: '2025-04-10',
      durationDays: 100,
    },
    projectChanges: [],
    counts: {
      totalRows: 3,
      validRows: 3,
      invalidRows: 0,
      newDates: 3,
      conflicts: 0,
      photosPresent: 0,
      photosMissing: 0,
    },
    blocking: [],
    invalidRows: [],
  };
}

function countRows(t: TestApp, table: string): number {
  const row = t.deps.db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get() as { total: number };
  return row.total;
}

/* ------------------------------------------------------------------ *
 * accounts
 * ------------------------------------------------------------------ */

describe('accounts repository', () => {
  it('stores the lower-cased uniqueness keys and returns camelCase booleans', async () => {
    const t = await makeApp();
    const created = t.deps.repos.accounts.create({
      username: 'Ravi',
      email: 'Ravi@Example.TEST',
      passwordHash: 'argon2id$stub',
    });

    expect(created.username).toBe('Ravi');
    expect(created.usernameLower).toBe('ravi');
    expect(created.emailLower).toBe('ravi@example.test');
    expect(created.emailVerifiedAt).toBeNull();
    expect(created.profilePublic).toBe(false);
    expect(Object.keys(created).some((key) => key.includes('_'))).toBe(false);

    expect(t.deps.repos.accounts.findByEmailLower('ravi@example.test')?.id).toBe(created.id);
    expect(t.deps.repos.accounts.findByUsernameLower('ravi')?.id).toBe(created.id);
    expect(t.deps.repos.accounts.findByEmailLower('Ravi@Example.TEST')).toBeUndefined();
  });

  it('verifies, renames, flips visibility and rehashes without touching other columns', async () => {
    const t = await makeApp();
    const account = t.deps.repos.accounts.create({
      username: 'ravi',
      email: 'ravi@example.test',
      passwordHash: 'first',
    });

    t.clock.advanceDays(1);
    const verified = t.deps.repos.accounts.markVerified(account.id);
    expect(verified?.emailVerifiedAt).toBe(t.clock.nowIso());

    const renamed = t.deps.repos.accounts.updateUsername(account.id, 'Ravi-2');
    expect(renamed?.username).toBe('Ravi-2');
    expect(renamed?.usernameLower).toBe('ravi-2');

    const shared = t.deps.repos.accounts.updateProfileVisibility(account.id, true);
    expect(shared?.profilePublic).toBe(true);
    expect(
      (t.deps.db.prepare('SELECT profile_public FROM accounts WHERE id = ?').get(account.id) as {
        profile_public: number;
      }).profile_public,
    ).toBe(1);

    const rehashed = t.deps.repos.accounts.updatePasswordHash(account.id, 'second');
    expect(rehashed?.passwordHash).toBe('second');
    expect(rehashed?.emailVerifiedAt).toBe(verified?.emailVerifiedAt);

    expect(t.deps.repos.accounts.countAll()).toBe(1);
    expect(t.deps.repos.accounts.deleteById(account.id)).toBe(true);
    expect(t.deps.repos.accounts.deleteById(account.id)).toBe(false);
    expect(t.deps.repos.accounts.countAll()).toBe(0);
  });

  it('lets the UNIQUE violation reach the service untranslated', async () => {
    const t = await makeApp();
    t.deps.repos.accounts.create({
      username: 'ravi',
      email: 'ravi@example.test',
      passwordHash: 'hash',
    });
    expect(() =>
      t.deps.repos.accounts.create({
        username: 'RAVI',
        email: 'other@example.test',
        passwordHash: 'hash',
      }),
    ).toThrow(/UNIQUE/);
  });
});

/* ------------------------------------------------------------------ *
 * projects
 * ------------------------------------------------------------------ */

describe('projects repository', () => {
  it('derives the inclusive range and patches only the supplied fields', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);

    const project = t.deps.repos.projects.create(account.id, {
      name: 'Ravifi 100',
      startDate: '2025-01-01',
      durationDays: 100,
    });
    expect(project.firstDate).toBe('2025-01-01');
    expect(project.lastDate).toBe('2025-04-10');

    const renamed = t.deps.repos.projects.update(account.id, { name: 'Ravifi 1000' });
    expect(renamed?.name).toBe('Ravifi 1000');
    expect(renamed?.startDate).toBe('2025-01-01');
    expect(renamed?.durationDays).toBe(100);

    const stretched = t.deps.repos.projects.update(account.id, { durationDays: 1000 });
    expect(stretched?.durationDays).toBe(1000);
    expect(stretched?.lastDate).toBe('2027-09-27');

    expect(t.deps.repos.projects.deleteByAccountId(account.id)).toBe(true);
    expect(t.deps.repos.projects.findByAccountId(account.id)).toBeUndefined();
    expect(t.deps.repos.projects.update(account.id, { name: 'gone' })).toBeUndefined();
  });

  it('makes the single-active-project rule a UNIQUE violation', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    t.deps.repos.projects.create(account.id, {
      name: 'One',
      startDate: '2025-01-01',
      durationDays: 10,
    });
    expect(() =>
      t.deps.repos.projects.create(account.id, {
        name: 'Two',
        startDate: '2025-02-01',
        durationDays: 10,
      }),
    ).toThrow(/UNIQUE/);
  });
});

/* ------------------------------------------------------------------ *
 * snapshots — the canonical encodings
 * ------------------------------------------------------------------ */

describe('snapshots repository', () => {
  it('round-trips an untested metric and a tested zero distinctly', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const project = await seedProject(t, account.id);

    const untested = t.deps.repos.snapshots.create(project.id, blankSnapshot({ date: '2025-01-10' }));
    const tested = t.deps.repos.snapshots.create(
      project.id,
      blankSnapshot({
        date: '2025-01-11',
        pullUps: 0,
        pushUps: 0,
        pistolSquatsLeft: 0,
        pistolSquatsRight: null,
        runSeconds: 300,
      }),
    );

    expect(untested.pullUps).toBeNull();
    expect(untested.pushUps).toBeNull();
    expect(untested.pistolSquatsLeft).toBeNull();
    expect(untested.pistolSquatsRight).toBeNull();
    expect(untested.runSeconds).toBeNull();
    expect(untested.weightKg).toBeNull();
    expect(untested.notesMarkdown).toBeNull();

    expect(tested.pullUps).toBe(0);
    expect(tested.pushUps).toBe(0);
    expect(tested.pistolSquatsLeft).toBe(0);
    expect(tested.pistolSquatsRight).toBeNull();
    expect(tested.runSeconds).toBe(300);

    // The distinction is real in SQL too: NULL, not a sentinel.
    const raw = t.deps.db
      .prepare('SELECT pull_ups FROM snapshots WHERE id = ?')
      .get(untested.id) as { pull_ups: number | null };
    expect(raw.pull_ups).toBeNull();

    const reread = t.deps.repos.snapshots.findById(account.id, tested.id);
    expect(reread?.pullUps).toBe(0);
    expect(t.deps.repos.snapshots.findById(account.id, untested.id)?.pullUps).toBeNull();
  });

  it('stores weight as exact text, never a float', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const project = await seedProject(t, account.id);

    const created = t.deps.repos.snapshots.create(
      project.id,
      blankSnapshot({ date: '2025-01-12', weightKg: '82.40' }),
    );
    expect(created.weightKg).toBe('82.40');

    const reread = t.deps.repos.snapshots.findByDate(project.id, '2025-01-12');
    expect(reread?.weightKg).toBe('82.40');
    expect(typeof reread?.weightKg).toBe('string');

    const raw = t.deps.db
      .prepare('SELECT weight_kg, typeof(weight_kg) AS kind FROM snapshots WHERE id = ?')
      .get(created.id) as { weight_kg: string; kind: string };
    expect(raw.weight_kg).toBe('82.40');
    expect(raw.kind).toBe('text');

    // A long decimal survives too: no rounding, no exponent, no re-canonicalisation.
    const precise = t.deps.repos.snapshots.create(
      project.id,
      blankSnapshot({ date: '2025-01-13', weightKg: '0.125' }),
    );
    expect(t.deps.repos.snapshots.findById(account.id, precise.id)?.weightKg).toBe('0.125');
  });

  it('enforces UNIQUE(project_id, snapshot_date) in the database', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const project = await seedProject(t, account.id);

    t.deps.repos.snapshots.create(project.id, blankSnapshot({ date: '2025-02-01' }));
    expect(() =>
      t.deps.repos.snapshots.create(project.id, blankSnapshot({ date: '2025-02-01', pullUps: 5 })),
    ).toThrow(/UNIQUE/);
    expect(t.deps.repos.snapshots.countByProject(project.id)).toBe(1);

    // The same date under a different project is fine: the constraint is per project.
    const other = await seedAccount(t);
    const otherProject = await seedProject(t, other.id);
    expect(() =>
      t.deps.repos.snapshots.create(otherProject.id, blankSnapshot({ date: '2025-02-01' })),
    ).not.toThrow();
  });

  it('lists newest first, ascending for export, and reports every occupied date', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const project = await seedProject(t, account.id);

    for (const date of ['2025-01-05', '2025-01-01', '2025-01-03']) {
      t.deps.repos.snapshots.create(project.id, blankSnapshot({ date }));
    }

    expect(t.deps.repos.snapshots.listByProject(project.id).map((s) => s.date)).toEqual([
      '2025-01-05',
      '2025-01-03',
      '2025-01-01',
    ]);
    expect(t.deps.repos.snapshots.listByProjectAscending(project.id).map((s) => s.date)).toEqual([
      '2025-01-01',
      '2025-01-03',
      '2025-01-05',
    ]);
    expect(t.deps.repos.snapshots.listDates(project.id)).toEqual([
      '2025-01-01',
      '2025-01-03',
      '2025-01-05',
    ]);
    expect(t.deps.repos.snapshots.countByProject(project.id)).toBe(3);
  });

  it('updates every field including blanking a value, and stamps updatedAt from the clock', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const project = await seedProject(t, account.id);
    const created = t.deps.repos.snapshots.create(
      project.id,
      blankSnapshot({ date: '2025-01-10', pullUps: 12, notesMarkdown: '# day one' }),
    );

    t.clock.advanceDays(2);
    const updated = t.deps.repos.snapshots.update(
      project.id,
      created.id,
      blankSnapshot({ date: '2025-01-20', pushUps: 40 }),
    );
    expect(updated?.date).toBe('2025-01-20');
    expect(updated?.pullUps).toBeNull();
    expect(updated?.pushUps).toBe(40);
    expect(updated?.notesMarkdown).toBeNull();
    expect(updated?.updatedAt).toBe(t.clock.nowIso());

    expect(
      t.deps.repos.snapshots.update(project.id, 'NOSUCHSNAPSHOT', blankSnapshot()),
    ).toBeUndefined();
    expect(t.deps.repos.snapshots.deleteById(project.id, created.id)).toBe(true);
    expect(t.deps.repos.snapshots.deleteById(project.id, created.id)).toBe(false);
  });

  it('replaces a date wholesale and reports the photo that became unreferenced', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const project = await seedProject(t, account.id);
    const seeded = await seedSnapshot(t, account.id, {
      date: '2025-01-15',
      photo: true,
      pullUps: 9,
      notesMarkdown: 'before',
    });
    expect(seeded.photo).not.toBeNull();

    const result = t.deps.repos.snapshots.replaceForDate(
      project.id,
      blankSnapshot({ date: '2025-01-15', pushUps: 3 }),
    );

    expect(result.replacedPhotoId).toBe(seeded.photo?.id);
    expect(result.snapshot.id).not.toBe(seeded.id);
    expect(result.snapshot.pullUps).toBeNull();
    expect(result.snapshot.notesMarkdown).toBeNull();
    expect(result.snapshot.photo).toBeNull();
    expect(t.deps.repos.snapshots.countByProject(project.id)).toBe(1);

    // Nothing existed for a fresh date, so nothing became unreferenced.
    const fresh = t.deps.repos.snapshots.replaceForDate(
      project.id,
      blankSnapshot({ date: '2025-01-16' }),
    );
    expect(fresh.replacedPhotoId).toBeNull();
  });

  it('projects a photo as an id, a URL and its intrinsic size', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id);
    const seeded = await seedSnapshot(t, account.id, { date: '2025-01-18', photo: true });

    const reread = t.deps.repos.snapshots.findById(account.id, seeded.id);
    expect(reread?.photo?.id).toBe(seeded.photo?.id);
    expect(reread?.photo?.url).toBe(`/api/photos/${String(seeded.photo?.id)}`);
    expect(reread?.photo?.width).toBeGreaterThan(0);
    expect(reread?.photo?.height).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ *
 * account scoping
 * ------------------------------------------------------------------ */

describe('account scoping', () => {
  it('returns undefined — not another account’s row — for every scoped lookup', async () => {
    const t = await makeApp();
    const owner = await seedAccount(t);
    const stranger = await seedAccount(t);
    const project = await seedProject(t, owner.id);
    const snapshot = await seedSnapshot(t, owner.id, { date: '2025-01-20', photo: true });
    const photoId = snapshot.photo?.id ?? '';

    const subscription = t.deps.repos.pushSubscriptions.upsertByEndpoint(owner.id, {
      endpoint: 'https://push.example.test/owner',
      keys: { p256dh: 'p', auth: 'a' },
      timeZone: 'Europe/Rome',
    });
    const staging = t.deps.repos.importStagings.create(owner.id, {
      kind: 'csv',
      uploadPath: '/tmp/nowhere',
      preview: samplePreview(),
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    const session = t.deps.repos.sessions.create(owner.id, {
      tokenHash: 'ownerhash',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    const token = t.deps.repos.tokens.create(owner.id, {
      purpose: 'password_reset',
      tokenHash: 'ownertoken',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });

    expect(t.deps.repos.snapshots.findById(stranger.id, snapshot.id)).toBeUndefined();
    expect(t.deps.repos.snapshots.findById(owner.id, snapshot.id)?.id).toBe(snapshot.id);

    expect(t.deps.repos.photos.findById(stranger.id, photoId)).toBeUndefined();
    expect(t.deps.repos.photos.findById(owner.id, photoId)?.id).toBe(photoId);
    expect(t.deps.repos.photos.isReferencedByAccount(stranger.id, photoId)).toBe(false);
    expect(t.deps.repos.photos.isReferencedByAccount(owner.id, photoId)).toBe(true);
    expect(t.deps.repos.photos.listIdsByAccount(stranger.id)).toEqual([]);

    expect(t.deps.repos.pushSubscriptions.findById(stranger.id, subscription.id)).toBeUndefined();
    expect(t.deps.repos.pushSubscriptions.listByAccount(stranger.id)).toEqual([]);
    expect(
      t.deps.repos.pushSubscriptions.update(stranger.id, subscription.id, { enabled: false }),
    ).toBeUndefined();
    expect(t.deps.repos.pushSubscriptions.deleteById(stranger.id, subscription.id)).toBe(false);

    expect(
      t.deps.repos.importStagings.findActive(stranger.id, staging.id, t.clock.nowIso()),
    ).toBeUndefined();
    expect(t.deps.repos.importStagings.consume(stranger.id, staging.id)).toBe(false);

    expect(t.deps.repos.sessions.deleteById(stranger.id, session.id)).toBe(false);
    expect(t.deps.repos.tokens.consume(stranger.id, token.id)).toBe(false);

    expect(t.deps.repos.projects.findByAccountId(stranger.id)).toBeUndefined();
    expect(t.deps.repos.projects.deleteByAccountId(stranger.id)).toBe(false);

    // Everything the stranger could not touch is still exactly where it was.
    expect(t.deps.repos.snapshots.countByProject(project.id)).toBe(1);
    expect(t.deps.repos.pushSubscriptions.findById(owner.id, subscription.id)?.enabled).toBe(true);
    expect(t.deps.repos.tokens.findByHash('ownertoken')?.consumedAt).toBeNull();
  });
});

/* ------------------------------------------------------------------ *
 * cascades
 * ------------------------------------------------------------------ */

describe('foreign-key cascades', () => {
  it('deleting an account removes every row that hangs off it', async () => {
    const t = await makeApp();
    expect(t.deps.db.pragma('foreign_keys', { simple: true })).toBe(1);

    const account = await seedAccount(t);
    const survivor = await seedAccount(t);
    await seedProject(t, account.id);
    await seedProject(t, survivor.id);
    await seedSnapshot(t, account.id, { date: '2025-01-02', photo: true });
    await seedSnapshot(t, survivor.id, { date: '2025-01-02', photo: true });

    t.deps.repos.sessions.create(account.id, {
      tokenHash: 'doomed-session',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    t.deps.repos.tokens.create(account.id, {
      purpose: 'email_verification',
      tokenHash: 'doomed-token',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    const subscription = t.deps.repos.pushSubscriptions.upsertByEndpoint(account.id, {
      endpoint: 'https://push.example.test/doomed',
      keys: { p256dh: 'p', auth: 'a' },
      timeZone: 'Europe/Rome',
    });
    t.deps.repos.reminderSchedule.upsert(subscription.id, {
      milestoneDay: 50,
      targetDate: '2025-02-19',
      dueAt: '2025-02-19T07:00:00.000Z',
      state: 'pending',
    });
    t.deps.repos.importStagings.create(account.id, {
      kind: 'zip',
      uploadPath: '/tmp/doomed',
      preview: samplePreview(),
      expiresAt: '2999-01-01T00:00:00.000Z',
    });

    expect(countRows(t, 'projects')).toBe(2);
    expect(countRows(t, 'snapshots')).toBe(2);
    expect(countRows(t, 'photos')).toBe(2);
    expect(countRows(t, 'reminder_schedule')).toBe(1);

    expect(t.deps.repos.accounts.deleteById(account.id)).toBe(true);

    expect(countRows(t, 'projects')).toBe(1);
    expect(countRows(t, 'snapshots')).toBe(1);
    expect(countRows(t, 'photos')).toBe(1);
    expect(countRows(t, 'sessions')).toBe(1); // the survivor's seeded session
    expect(countRows(t, 'account_tokens')).toBe(0);
    expect(countRows(t, 'push_subscriptions')).toBe(0);
    expect(countRows(t, 'reminder_schedule')).toBe(0);
    expect(countRows(t, 'import_stagings')).toBe(0);

    // The survivor is untouched.
    expect(t.deps.repos.projects.findByAccountId(survivor.id)).toBeDefined();
    expect(t.deps.repos.sessions.findByTokenHash('doomed-session')).toBeUndefined();
  });

  it('deleting a subscription cascades its schedule rows', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const subscription = t.deps.repos.pushSubscriptions.upsertByEndpoint(account.id, {
      endpoint: 'https://push.example.test/one',
      keys: { p256dh: 'p', auth: 'a' },
      timeZone: 'Europe/Rome',
    });
    t.deps.repos.reminderSchedule.upsert(subscription.id, {
      milestoneDay: 50,
      targetDate: '2025-02-19',
      dueAt: '2025-02-19T07:00:00.000Z',
      state: 'pending',
    });

    expect(t.deps.repos.pushSubscriptions.deleteById(account.id, subscription.id)).toBe(true);
    expect(countRows(t, 'reminder_schedule')).toBe(0);
  });

  it('refuses a snapshot whose project does not exist', async () => {
    const t = await makeApp();
    expect(() =>
      t.deps.repos.snapshots.create('NOSUCHPROJECT', blankSnapshot()),
    ).toThrow(/FOREIGN KEY/);
  });
});

/* ------------------------------------------------------------------ *
 * photos
 * ------------------------------------------------------------------ */

describe('photos repository', () => {
  it('accepts a pre-generated id and answers the media authorization questions', async () => {
    const t = await makeApp();
    const owner = await seedAccount(t);
    const stranger = await seedAccount(t);
    const photoId = t.deps.ids.ulid();

    const photo = t.deps.repos.photos.create(owner.id, {
      id: photoId,
      byteSize: 1234,
      width: 1600,
      height: 1200,
      sha256: 'a'.repeat(64),
    });
    expect(photo.id).toBe(photoId);
    expect(photo.accountId).toBe(owner.id);
    expect(photo.byteSize).toBe(1234);
    expect(photo.createdAt).toBe(t.clock.nowIso());

    expect(t.deps.repos.photos.findOwnerAccountId(photoId)).toBe(owner.id);
    expect(t.deps.repos.photos.findOwnerAccountId('NOSUCHPHOTO')).toBeUndefined();
    expect(t.deps.repos.photos.isReferencedByAccount(owner.id, photoId)).toBe(false);

    await seedProject(t, owner.id);
    const project = t.deps.repos.projects.findByAccountId(owner.id);
    t.deps.repos.snapshots.create(
      project?.id ?? '',
      blankSnapshot({ date: '2025-01-04', photoId }),
    );
    expect(t.deps.repos.photos.isReferencedByAccount(owner.id, photoId)).toBe(true);
    expect(t.deps.repos.photos.findIdsForProject(project?.id ?? '')).toEqual([photoId]);
    expect(t.deps.repos.photos.deleteById(stranger.id, photoId)).toBe(false);
  });

  it('lists only unreferenced rows older than the grace cutoff', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id);
    const attached = await seedSnapshot(t, account.id, { date: '2025-01-06', photo: true });

    const loose = t.deps.repos.photos.create(account.id, {
      byteSize: 10,
      width: 10,
      height: 10,
      sha256: 'b'.repeat(64),
    });

    // Nothing is older than "now"; the grace window protects an in-flight write.
    expect(t.deps.repos.photos.listUnreferenced(t.clock.nowIso())).toEqual([]);

    t.clock.advanceDays(1);
    const unreferenced = t.deps.repos.photos.listUnreferenced(t.clock.nowIso());
    expect(unreferenced.map((photo) => photo.id)).toEqual([loose.id]);
    expect(unreferenced.map((photo) => photo.id)).not.toContain(attached.photo?.id);

    expect(t.deps.repos.photos.deleteById(account.id, loose.id)).toBe(true);
    expect(t.deps.repos.photos.listUnreferenced(t.clock.nowIso())).toEqual([]);
  });

  it('nulls the snapshot photo link rather than deleting the snapshot', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    await seedProject(t, account.id);
    const snapshot = await seedSnapshot(t, account.id, { date: '2025-01-07', photo: true });

    expect(t.deps.repos.photos.deleteById(account.id, snapshot.photo?.id ?? '')).toBe(true);
    const reread = t.deps.repos.snapshots.findById(account.id, snapshot.id);
    expect(reread).toBeDefined();
    expect(reread?.photo).toBeNull();
  });
});

/* ------------------------------------------------------------------ *
 * sessions and tokens
 * ------------------------------------------------------------------ */

describe('sessions repository', () => {
  it('creates, resolves by hash, rolls forward and revokes selectively', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);

    const first = t.deps.repos.sessions.create(account.id, {
      tokenHash: 'hash-1',
      expiresAt: '2025-04-09T09:00:00.000Z',
    });
    const second = t.deps.repos.sessions.create(account.id, {
      tokenHash: 'hash-2',
      expiresAt: '2025-04-09T09:00:00.000Z',
    });

    expect(t.deps.repos.sessions.findByTokenHash('hash-1')?.id).toBe(first.id);
    expect(t.deps.repos.sessions.findByTokenHash('nope')).toBeUndefined();
    expect(first.accountId).toBe(account.id);
    expect(first.lastSeenAt).toBe(first.createdAt);

    t.clock.advanceDays(2);
    expect(t.deps.repos.sessions.touch(account.id, first.id, '2025-04-11T09:00:00.000Z')).toBe(true);
    const rolled = t.deps.repos.sessions.findByTokenHash('hash-1');
    expect(rolled?.lastSeenAt).toBe(t.clock.nowIso());
    expect(rolled?.expiresAt).toBe('2025-04-11T09:00:00.000Z');

    // The reset flow keeps only the session it just issued.
    expect(t.deps.repos.sessions.deleteAllExceptForAccount(account.id, second.id)).toBe(2);
    expect(t.deps.repos.sessions.findByTokenHash('hash-2')?.id).toBe(second.id);
    expect(t.deps.repos.sessions.findByTokenHash('hash-1')).toBeUndefined();

    expect(t.deps.repos.sessions.deleteExpired('2999-01-01T00:00:00.000Z')).toBe(1);
    expect(t.deps.repos.sessions.deleteByAccountId(account.id)).toBe(0);
  });
});

describe('account tokens repository', () => {
  it('consumes once and only once, and sweeps expired or consumed rows', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);

    const token = t.deps.repos.tokens.create(account.id, {
      purpose: 'email_verification',
      tokenHash: 'verify-hash',
      expiresAt: '2025-03-11T09:00:00.000Z',
    });
    expect(token.consumedAt).toBeNull();
    expect(token.createdAt).toBe(t.clock.nowIso());
    expect(t.deps.repos.tokens.findByHash('verify-hash')?.id).toBe(token.id);

    t.clock.advanceMs(1000);
    expect(t.deps.repos.tokens.consume(account.id, token.id)).toBe(true);
    expect(t.deps.repos.tokens.findByHash('verify-hash')?.consumedAt).toBe(t.clock.nowIso());
    expect(t.deps.repos.tokens.consume(account.id, token.id)).toBe(false);

    t.deps.repos.tokens.create(account.id, {
      purpose: 'password_reset',
      tokenHash: 'reset-1',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    t.deps.repos.tokens.create(account.id, {
      purpose: 'password_reset',
      tokenHash: 'reset-2',
      expiresAt: '2999-01-01T00:00:00.000Z',
    });
    expect(t.deps.repos.tokens.deleteForAccountAndPurpose(account.id, 'password_reset')).toBe(2);

    // The consumed verification token is still there until the cleanup job runs.
    expect(t.deps.repos.tokens.deleteExpiredOrConsumed(t.clock.nowIso())).toBe(1);
    expect(t.deps.repos.tokens.findByHash('verify-hash')).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ *
 * push subscriptions and the reminder schedule
 * ------------------------------------------------------------------ */

describe('push subscriptions repository', () => {
  it('upserts by endpoint without resurrecting a disabled installation', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const input = {
      endpoint: 'https://push.example.test/abc',
      keys: { p256dh: 'key-1', auth: 'auth-1' },
      timeZone: 'Europe/Rome',
    };

    const first = t.deps.repos.pushSubscriptions.upsertByEndpoint(account.id, input);
    expect(first.enabled).toBe(true);
    expect(first.failureCount).toBe(0);
    expect(first.lastErrorAt).toBeNull();
    expect(Object.keys(first).some((key) => key.includes('_'))).toBe(false);

    const disabled = t.deps.repos.pushSubscriptions.update(account.id, first.id, {
      enabled: false,
      failureCount: 3,
      lastErrorAt: '2025-03-10T09:00:00.000Z',
    });
    expect(disabled?.enabled).toBe(false);
    expect(disabled?.failureCount).toBe(3);
    expect(t.deps.repos.pushSubscriptions.listEnabledByAccount(account.id)).toEqual([]);

    // Re-subscribing after a browser key rotation is idempotent and does not re-enable.
    const again = t.deps.repos.pushSubscriptions.upsertByEndpoint(account.id, {
      ...input,
      keys: { p256dh: 'key-2', auth: 'auth-2' },
      timeZone: 'America/New_York',
    });
    expect(again.id).toBe(first.id);
    expect(again.p256dhKey).toBe('key-2');
    expect(again.timeZone).toBe('America/New_York');
    expect(again.enabled).toBe(false);
    expect(t.deps.repos.pushSubscriptions.listByAccount(account.id)).toHaveLength(1);

    const cleared = t.deps.repos.pushSubscriptions.update(account.id, first.id, {
      enabled: true,
      lastErrorAt: null,
    });
    expect(cleared?.enabled).toBe(true);
    expect(cleared?.lastErrorAt).toBeNull();
    expect(cleared?.failureCount).toBe(3); // untouched: it was not in the patch
    expect(cleared?.timeZone).toBe('America/New_York');

    expect(t.deps.repos.pushSubscriptions.deleteByEndpoint(account.id, input.endpoint)).toBe(true);
    expect(t.deps.repos.pushSubscriptions.listByAccount(account.id)).toEqual([]);
  });
});

describe('reminder schedule repository', () => {
  it('keeps one row per (subscription, milestone) and moves it through its states', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const subscription = t.deps.repos.pushSubscriptions.upsertByEndpoint(account.id, {
      endpoint: 'https://push.example.test/sched',
      keys: { p256dh: 'p', auth: 'a' },
      timeZone: 'Europe/Rome',
    });

    const pending = t.deps.repos.reminderSchedule.upsert(subscription.id, {
      milestoneDay: 50,
      targetDate: '2025-02-19',
      dueAt: '2025-02-19T07:00:00.000Z',
      state: 'pending',
    });
    expect(pending.attempts).toBe(0);
    expect(pending.sentAt).toBeNull();

    // A time-zone change recomputes due_at in place rather than adding a row.
    const moved = t.deps.repos.reminderSchedule.upsert(subscription.id, {
      milestoneDay: 50,
      targetDate: '2025-02-19',
      dueAt: '2025-02-19T13:00:00.000Z',
      state: 'pending',
    });
    expect(moved.id).toBe(pending.id);
    expect(moved.dueAt).toBe('2025-02-19T13:00:00.000Z');
    expect(t.deps.repos.reminderSchedule.listBySubscription(subscription.id)).toHaveLength(1);

    t.deps.repos.reminderSchedule.upsert(subscription.id, {
      milestoneDay: 100,
      targetDate: '2025-04-10',
      dueAt: '2025-04-10T06:00:00.000Z',
      state: 'suppressed',
    });
    expect(
      t.deps.repos.reminderSchedule.listBySubscription(subscription.id).map((r) => r.milestoneDay),
    ).toEqual([50, 100]);

    const sent = t.deps.repos.reminderSchedule.updateState(subscription.id, pending.id, {
      state: 'sent',
      attempts: 1,
      sentAt: '2025-02-19T13:00:01.000Z',
    });
    expect(sent?.state).toBe('sent');
    expect(sent?.attempts).toBe(1);
    expect(sent?.sentAt).toBe('2025-02-19T13:00:01.000Z');
    expect(
      t.deps.repos.reminderSchedule.updateState('OTHERSUBSCRIPTION', pending.id, { state: 'failed' }),
    ).toBeUndefined();

    // Recomputation drops only the non-terminal rows.
    expect(t.deps.repos.reminderSchedule.deleteByStates(subscription.id, ['pending', 'suppressed'])).toBe(1);
    expect(t.deps.repos.reminderSchedule.deleteByStates(subscription.id, [])).toBe(0);
    expect(
      t.deps.repos.reminderSchedule.listBySubscription(subscription.id).map((r) => r.state),
    ).toEqual(['sent']);

    expect(t.deps.repos.reminderSchedule.deleteBySubscription(subscription.id)).toBe(1);
  });

  it('selects due pending rows with everything the dispatcher needs, oldest first', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const enabled = t.deps.repos.pushSubscriptions.upsertByEndpoint(account.id, {
      endpoint: 'https://push.example.test/on',
      keys: { p256dh: 'pk', auth: 'ak' },
      timeZone: 'Europe/Rome',
    });
    const off = t.deps.repos.pushSubscriptions.upsertByEndpoint(account.id, {
      endpoint: 'https://push.example.test/off',
      keys: { p256dh: 'pk2', auth: 'ak2' },
      timeZone: 'Europe/Rome',
    });
    t.deps.repos.pushSubscriptions.update(account.id, off.id, { enabled: false });

    t.deps.repos.reminderSchedule.upsert(enabled.id, {
      milestoneDay: 100,
      targetDate: '2025-02-20',
      dueAt: '2025-02-20T07:00:00.000Z',
      state: 'pending',
    });
    t.deps.repos.reminderSchedule.upsert(enabled.id, {
      milestoneDay: 50,
      targetDate: '2025-02-19',
      dueAt: '2025-02-19T07:00:00.000Z',
      state: 'pending',
    });
    t.deps.repos.reminderSchedule.upsert(enabled.id, {
      milestoneDay: 150,
      targetDate: '2025-09-01',
      dueAt: '2025-09-01T06:00:00.000Z',
      state: 'pending',
    });
    t.deps.repos.reminderSchedule.upsert(off.id, {
      milestoneDay: 50,
      targetDate: '2025-02-19',
      dueAt: '2025-02-19T07:00:00.000Z',
      state: 'pending',
    });

    const due = t.deps.repos.reminderSchedule.listPendingDue('2025-03-01T00:00:00.000Z', 10);
    expect(due.map((row) => row.milestoneDay)).toEqual([50, 100]);
    const first = due[0];
    expect(first?.endpoint).toBe('https://push.example.test/on');
    expect(first?.p256dhKey).toBe('pk');
    expect(first?.authKey).toBe('ak');
    expect(first?.timeZone).toBe('Europe/Rome');
    expect(first?.accountId).toBe(account.id);

    expect(t.deps.repos.reminderSchedule.listPendingDue('2025-03-01T00:00:00.000Z', 1)).toHaveLength(1);
    expect(t.deps.repos.reminderSchedule.listPendingDue('2025-01-01T00:00:00.000Z', 10)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * import stagings
 * ------------------------------------------------------------------ */

describe('import stagings repository', () => {
  it('round-trips the preview object and expires the record', async () => {
    const t = await makeApp();
    const account = await seedAccount(t);
    const stagingId = t.deps.ids.ulid();

    const staging = t.deps.repos.importStagings.create(account.id, {
      id: stagingId,
      kind: 'zip',
      uploadPath: `/tmp/uploads/${stagingId}`,
      preview: samplePreview(),
      expiresAt: '2025-03-10T09:30:00.000Z',
    });
    expect(staging.id).toBe(stagingId);
    expect(staging.consumedAt).toBeNull();
    expect(staging.preview).toEqual(samplePreview());
    expect(staging.preview.counts.totalRows).toBe(3);

    const active = t.deps.repos.importStagings.findActive(account.id, stagingId, t.clock.nowIso());
    expect(active?.uploadPath).toBe(`/tmp/uploads/${stagingId}`);
    expect(active?.kind).toBe('zip');

    // Past its TTL it is no longer active, even though the row is still there.
    expect(
      t.deps.repos.importStagings.findActive(account.id, stagingId, '2025-03-10T10:00:00.000Z'),
    ).toBeUndefined();

    expect(t.deps.repos.importStagings.consume(account.id, stagingId)).toBe(true);
    expect(t.deps.repos.importStagings.consume(account.id, stagingId)).toBe(false);
    expect(
      t.deps.repos.importStagings.findActive(account.id, stagingId, t.clock.nowIso()),
    ).toBeUndefined();

    const expired = t.deps.repos.importStagings.listExpired(t.clock.nowIso());
    expect(expired.map((row) => row.uploadPath)).toEqual([`/tmp/uploads/${stagingId}`]);
    expect(t.deps.repos.importStagings.deleteExpired(t.clock.nowIso())).toBe(1);
    expect(t.deps.repos.importStagings.listExpired(t.clock.nowIso())).toEqual([]);
  });

  it('deletes only the requesting account’s staging', async () => {
    const t = await makeApp();
    const owner = await seedAccount(t);
    const stranger = await seedAccount(t);
    const staging = t.deps.repos.importStagings.create(owner.id, {
      kind: 'csv',
      uploadPath: '/tmp/uploads/csv',
      preview: samplePreview(),
      expiresAt: '2999-01-01T00:00:00.000Z',
    });

    expect(t.deps.repos.importStagings.deleteById(stranger.id, staging.id)).toBe(false);
    expect(t.deps.repos.importStagings.deleteById(owner.id, staging.id)).toBe(true);
  });
});
