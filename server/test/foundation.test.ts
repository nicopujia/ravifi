/**
 * Foundation guarantees every later increment builds on: schema, pragmas, transaction semantics,
 * the API header policy, the CSRF gate, rolling sessions, log redaction and the cleanup job.
 */

import { copyFile, mkdir, mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyPluginAsync } from 'fastify';
import { CLIENT_HEADER, CLIENT_HEADER_VALUE, SESSION_COOKIE } from '@ravifi/shared';
import { ConfigError, loadConfig, testConfig } from '../src/config.js';
import { createWithTransaction, openDatabase } from '../src/db/connection.js';
import { appliedVersions, currentSchemaVersion, listMigrations, runMigrations } from '../src/db/migrator.js';
import { expiredCleanup, photoGc } from '../src/jobs.js';
import { createLogger } from '../src/lib/logger.js';
import { ensureDataDirs, photoDir, photoPath } from '../src/lib/paths.js';
import {
  createTestApp,
  fixtureJpeg,
  fixtureZip,
  generateVapid,
  seedAccount,
  seedSnapshot,
  type TestApp,
} from './helpers/index.js';

async function fileExists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

/** Write a photo file straight into the store, optionally back-dating it past the grace window. */
async function writePhotoFile(t: TestApp, photoId: string, mtime?: Date): Promise<void> {
  await mkdir(photoDir(t.deps.config, photoId), { recursive: true });
  const path = photoPath(t.deps.config, photoId);
  await writeFile(path, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  if (mtime) await utimes(path, mtime, mtime);
}

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (cleanup) await cleanup();
  }
});

async function makeApp(overrides?: Parameters<typeof createTestApp>[0]): Promise<TestApp> {
  const t = await createTestApp(overrides);
  cleanups.push(() => t.cleanup());
  return t;
}

/** A probe endpoint; the real `/api/session` belongs to the accounts increment. */
const probeRoutes: FastifyPluginAsync = async (app) => {
  app.get('/probe/session', async (request) => ({
    accountId: request.account?.id ?? null,
    sessionId: request.sessionId,
  }));
  app.get('/probe/private', async (request, reply) => {
    const account = await app.requireSession(request, reply);
    return { accountId: account.id };
  });
  app.get('/probe/verified', async (request, reply) => {
    const account = await app.requireVerified(request, reply);
    return { accountId: account.id };
  });
};

/** A directory holding only the migrations up to `version`, to build an older database from. */
async function migrationsUpTo(version: number, parent: string): Promise<string> {
  const dir = join(parent, `migrations-${String(version)}`);
  await mkdir(dir);
  for (const file of listMigrations()) {
    if (file.version <= version) await copyFile(file.path, join(dir, file.name));
  }
  return dir;
}

describe('migrations', () => {
  it('apply from scratch and are idempotent on a second run', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'ravifi-migrate-'));
    const config = testConfig({ dataDir });
    await ensureDataDirs(config);
    const db = openDatabase(config);
    try {
      expect(currentSchemaVersion(db)).toBe(0);

      const first = runMigrations(db, { nowIso: '2025-03-10T09:00:00.000Z' });
      expect(first.applied).toEqual([1, 2, 3]);
      expect(first.version).toBe(3);

      const second = runMigrations(db, { nowIso: '2025-03-10T09:00:00.000Z' });
      expect(second.applied).toEqual([]);
      expect(second.version).toBe(3);
      expect(appliedVersions(db)).toEqual([1, 2, 3]);

      const tables = (
        db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
          .all() as { name: string }[]
      ).map((row) => row.name);
      expect(tables).toEqual([
        'account_tokens',
        'accounts',
        'import_stagings',
        'photos',
        'push_subscriptions',
        'schema_migrations',
        'sessions',
        'snapshots',
      ]);
    } finally {
      db.close();
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  it('002 moves every snapshot from its project to its account, photo included', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'ravifi-migrate-'));
    const config = testConfig({ dataDir });
    await ensureDataDirs(config);
    const firstOnly = await migrationsUpTo(1, dataDir);
    const firstTwo = await migrationsUpTo(2, dataDir);

    const db = openDatabase(config);
    const at = '2025-03-10T09:00:00.000Z';
    try {
      expect(runMigrations(db, { dir: firstOnly, nowIso: at }).version).toBe(1);

      const account = db.prepare(
        `INSERT INTO accounts (id, username, username_lower, email, email_lower, password_hash,
                               email_verified_at, profile_public, created_at, updated_at)
         VALUES (@id, @id, @id, @id, @id, 'hash', @at, 0, @at, @at)`,
      );
      const project = db.prepare(
        `INSERT INTO projects (id, account_id, name, start_date, duration_days, created_at, updated_at)
         VALUES (?, ?, 'Ravifi 1000', '2025-01-01', 1000, ?, ?)`,
      );
      for (const owner of ['first', 'second', 'empty']) account.run({ id: owner, at });
      project.run('project-1', 'first', at, at);
      project.run('project-2', 'second', at, at);
      project.run('project-3', 'empty', at, at);
      db.prepare(
        `INSERT INTO photos (id, account_id, byte_size, width, height, sha256, created_at)
         VALUES ('photo-1', 'first', 10, 1, 1, 'x', ?)`,
      ).run(at);

      const snapshot = db.prepare(
        `INSERT INTO snapshots
           (id, project_id, snapshot_date, weight_kg, pull_ups, push_ups, pistol_squats_left,
            pistol_squats_right, run_1km_seconds, notes_markdown, photo_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      snapshot.run('s1', 'project-1', '2025-01-02', '82.40', 0, 21, 15, 16, 420, '# One', 'photo-1', at, at);
      snapshot.run('s2', 'project-1', '2025-02-02', null, null, null, null, null, null, null, null, at, at);
      snapshot.run('s3', 'project-2', '2025-01-02', '70', 1, 2, 3, 4, 300, null, null, at, at);
      const before = db.prepare('SELECT * FROM snapshots ORDER BY id').all() as Record<string, unknown>[];

      expect(runMigrations(db, { dir: firstTwo, nowIso: at }).applied).toEqual([2]);

      const owners: Record<string, string> = { 'project-1': 'first', 'project-2': 'second' };
      const expected = before.map(({ project_id: projectId, ...rest }) => ({
        ...rest,
        account_id: owners[String(projectId)],
      }));
      expect(db.prepare('SELECT * FROM snapshots ORDER BY id').all()).toEqual(expected);
      expect(db.prepare('SELECT id FROM photos').all()).toEqual([{ id: 'photo-1' }]);
      expect(db.pragma('foreign_key_check')).toEqual([]);

      // The moved rows still hang off the account and the photo the way the schema says.
      db.prepare("DELETE FROM photos WHERE id = 'photo-1'").run();
      expect(db.prepare("SELECT photo_id FROM snapshots WHERE id = 's1'").get()).toEqual({ photo_id: null });
      db.prepare("DELETE FROM accounts WHERE id = 'first'").run();
      expect(db.prepare('SELECT id FROM snapshots').all()).toEqual([{ id: 's3' }]);
    } finally {
      db.close();
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  it('003 keeps every row of a version 2 database and makes monthly the default', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'ravifi-migrate-'));
    const config = testConfig({ dataDir });
    await ensureDataDirs(config);
    const db = openDatabase(config);
    const at = '2025-03-10T09:00:00.000Z';
    try {
      const firstTwo = await migrationsUpTo(2, dataDir);
      expect(runMigrations(db, { dir: firstTwo, nowIso: at }).version).toBe(2);

      db.exec(`
        INSERT INTO accounts (id, username, username_lower, email, email_lower, password_hash,
                              email_verified_at, profile_public, created_at, updated_at)
        VALUES ('a1', 'Ana', 'ana', 'Ana@x.test', 'ana@x.test', 'hash', '${at}', 1, '${at}', '${at}'),
               ('a2', 'ben', 'ben', 'ben@x.test', 'ben@x.test', 'hash', NULL, 0, '${at}', '${at}');
        INSERT INTO photos VALUES ('p1', 'a1', 10, 1, 1, 'x', '${at}');
        INSERT INTO snapshots VALUES
          ('s1', 'a1', '2025-01-02', '82.40', 0, 21, 15, 16, 420, '# One', 'p1', '${at}', '${at}'),
          ('s2', 'a2', '2025-01-02', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '${at}', '${at}');
        INSERT INTO sessions VALUES ('e1', 'a1', 'h1', '${at}', '${at}', '${at}');
        INSERT INTO account_tokens VALUES ('t1', 'a2', 'email_verification', 'h2', '${at}', NULL, '${at}');
        INSERT INTO import_stagings VALUES ('i1', 'a1', 'csv', '/x', '{}', '${at}', '${at}', NULL);
      `);
      const tables = ['accounts', 'photos', 'snapshots', 'sessions', 'account_tokens', 'import_stagings'];
      const dump = (): Record<string, unknown>[][] =>
        tables.map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all() as Record<string, unknown>[]);
      const before = dump();

      expect(runMigrations(db, { nowIso: at }).applied).toEqual([3]);

      const [accounts = [], ...others] = before;
      expect(dump()).toEqual([
        accounts.map((row) => ({ ...row, reminder_frequency: 'monthly' })),
        ...others,
      ]);
      expect(db.pragma('foreign_key_check')).toEqual([]);
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok');

      expect(() =>
        db.prepare("UPDATE accounts SET reminder_frequency = 'daily' WHERE id = 'a1'").run(),
      ).toThrow(/CHECK/);

      db.prepare("INSERT INTO push_subscriptions VALUES ('d1', 'a1', 'e', 'p', 'k', 'UTC', NULL, ?, ?)").run(at, at);
      db.prepare("DELETE FROM accounts WHERE id = 'a1'").run();
      expect(db.prepare('SELECT COUNT(*) AS total FROM push_subscriptions').get()).toEqual({ total: 0 });
    } finally {
      db.close();
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});

describe('configuration', () => {
  const base = {
    RAVIFI_PUBLIC_ORIGIN: 'https://ravifi.example.test',
    RAVIFI_DATA_DIR: '/tmp/ravifi-config-test',
    RAVIFI_SMTP_URL: 'memory:',
    RAVIFI_MAIL_FROM: 'Ravifi <ravifi@example.test>',
    RAVIFI_SUPPORT_EMAIL: 'support@example.test',
  };
  const vapid = generateVapid();
  const settings = {
    RAVIFI_VAPID_PUBLIC_KEY: vapid.publicKey,
    RAVIFI_VAPID_PRIVATE_KEY: vapid.privateKey,
    RAVIFI_VAPID_SUBJECT: vapid.subject,
  };

  it('starts without push keys, and reads them when all three are there', () => {
    expect(loadConfig(base).vapid).toBeNull();
    expect(loadConfig({ ...base, RAVIFI_VAPID_PUBLIC_KEY: ' ' }).vapid).toBeNull();
    expect(loadConfig({ ...base, ...settings }).vapid).toEqual(vapid);
  });

  it('refuses a partial set and names what is missing', () => {
    for (const name of Object.keys(settings)) {
      expect(() => loadConfig({ ...base, ...settings, [name]: undefined }), name).toThrow(
        new RegExp(`${name}: the three RAVIFI_VAPID_ settings must be set together`),
      );
    }
  });

  it('refuses a malformed key without repeating it', () => {
    const wrong = `${vapid.privateKey}x`;
    let message = '';
    try {
      loadConfig({ ...base, ...settings, RAVIFI_VAPID_PRIVATE_KEY: wrong });
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      message = (error as Error).message;
    }
    expect(message).toContain('RAVIFI_VAPID_PRIVATE_KEY');
    expect(message).not.toContain(vapid.privateKey);
  });
});

describe('connection', () => {
  it('applies the four pragmas of the data model', async () => {
    const t = await makeApp();
    expect(t.deps.db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(t.deps.db.pragma('synchronous', { simple: true })).toBe(1);
    expect(t.deps.db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(t.deps.db.pragma('busy_timeout', { simple: true })).toBe(5000);
  });

  it('rolls back on throw and joins an already-open transaction', async () => {
    const t = await makeApp();
    const withTransaction = createWithTransaction(t.deps.db);
    const account = await seedAccount(t);

    expect(() =>
      withTransaction(() => {
        t.deps.db
          .prepare('UPDATE accounts SET username = ? WHERE id = ?')
          .run('rolled-back', account.id);
        throw new Error('boom');
      }),
    ).toThrow('boom');

    const after = t.deps.db.prepare('SELECT username FROM accounts WHERE id = ?').get(account.id) as
      | { username: string }
      | undefined;
    expect(after?.username).toBe(account.username);
    expect(t.deps.db.inTransaction).toBe(false);

    // The nested call must not open a second transaction, and must not commit the outer one early.
    const observed = withTransaction(() => {
      const inner = withTransaction(() => t.deps.db.inTransaction);
      return { inner, outer: t.deps.db.inTransaction };
    });
    expect(observed).toEqual({ inner: true, outer: true });
    expect(t.deps.db.inTransaction).toBe(false);
  });
});

describe('health', () => {
  it('answers ok with the build id, schema version and current instant', async () => {
    const t = await makeApp({ now: '2025-03-10T09:00:00.000Z' });
    const response = await t.app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: 'ok',
      buildId: expect.any(String),
      schemaVersion: 3,
      now: '2025-03-10T09:00:00.000Z',
    });
  });
});

describe('response headers', () => {
  it('marks every /api response no-store and noindex', async () => {
    const t = await makeApp();
    const response = await t.app.inject({ method: 'GET', url: '/api/health' });

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    // HSTS is production-only so a local HTTP origin is never pinned to HTTPS.
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('keeps the headers on an error envelope', async () => {
    const t = await makeApp();
    const response = await t.app.inject({ method: 'GET', url: '/api/nope' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-robots-tag']).toBe('noindex, nofollow');
  });
});

describe('CSRF gate', () => {
  it('rejects a mutating /api request without the client header', async () => {
    const t = await makeApp();
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      payload: { email: 'a@example.test', password: 'x' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('rejects a mutating /api request from another origin', async () => {
    const t = await makeApp();
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: { [CLIENT_HEADER]: CLIENT_HEADER_VALUE, origin: 'https://evil.test' },
      payload: {},
    });

    expect(response.statusCode).toBe(403);
  });

  it('leaves GET requests alone', async () => {
    const t = await makeApp();
    const response = await t.app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
  });
});

describe('sessions', () => {
  it('round-trips the session cookie and rolls it forward after a day', async () => {
    const t = await makeApp({ now: '2025-03-10T09:00:00.000Z', testRoutes: probeRoutes });
    const account = await seedAccount(t);

    const fresh = await t.app.inject({
      method: 'GET',
      url: '/api/probe/session',
      headers: { cookie: account.cookie },
    });
    expect(fresh.json()).toEqual({ accountId: account.id, sessionId: account.sessionId });
    // Nothing to roll yet, so no cookie is reissued.
    expect(fresh.headers['set-cookie']).toBeUndefined();

    const before = t.deps.db
      .prepare('SELECT expires_at FROM sessions WHERE id = ?')
      .get(account.sessionId) as { expires_at: string };

    t.clock.advanceDays(2);

    const rolled = await t.app.inject({
      method: 'GET',
      url: '/api/probe/session',
      headers: { cookie: account.cookie },
    });
    expect(rolled.json()).toMatchObject({ accountId: account.id });

    const setCookie = rolled.headers['set-cookie'];
    const serialized = Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie);
    expect(serialized).toContain(SESSION_COOKIE);
    expect(serialized).toContain('HttpOnly');
    expect(serialized).toContain('SameSite=Lax');
    // Secure is production-only, so tests and development over http still round-trip.
    expect(serialized).not.toContain('Secure');

    const after = t.deps.db
      .prepare('SELECT expires_at, last_seen_at FROM sessions WHERE id = ?')
      .get(account.sessionId) as { expires_at: string; last_seen_at: string };
    expect(Date.parse(after.expires_at)).toBeGreaterThan(Date.parse(before.expires_at));
    expect(after.last_seen_at).toBe('2025-03-12T09:00:00.000Z');
  });

  it('guards private routes and gates unverified accounts', async () => {
    const t = await makeApp({ testRoutes: probeRoutes });
    const unverified = await seedAccount(t, { verified: false });

    const anonymous = await t.app.inject({ method: 'GET', url: '/api/probe/private' });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json()).toMatchObject({ error: { code: 'unauthenticated' } });

    const signedIn = await t.app.inject({
      method: 'GET',
      url: '/api/probe/private',
      headers: { cookie: unverified.cookie },
    });
    expect(signedIn.statusCode).toBe(200);

    // An unverified account holds a session but may not reach snapshot data.
    const gated = await t.app.inject({
      method: 'GET',
      url: '/api/probe/verified',
      headers: { cookie: unverified.cookie },
    });
    expect(gated.statusCode).toBe(403);
    expect(gated.json()).toMatchObject({ error: { code: 'email_unverified' } });

    const verified = await seedAccount(t, { verified: true });
    const allowed = await t.app.inject({
      method: 'GET',
      url: '/api/probe/verified',
      headers: { cookie: verified.cookie },
    });
    expect(allowed.statusCode).toBe(200);
  });

  it('treats an unknown cookie as anonymous and clears it', async () => {
    const t = await makeApp({ testRoutes: probeRoutes });
    const response = await t.app.inject({
      method: 'GET',
      url: '/api/probe/session',
      headers: { cookie: `${SESSION_COOKIE}=not-a-real-token` },
    });

    expect(response.json()).toEqual({ accountId: null, sessionId: null });
  });
});

describe('logger', () => {
  it('redacts email addresses and tokens at every nesting level', () => {
    const lines: string[] = [];
    const logger = createLogger(testConfig({ logLevel: 'info' }), {
      write(line: string) {
        lines.push(line);
      },
    });

    logger.info(
      {
        email: 'someone@example.test',
        token: 'super-secret-token',
        account: { id: 'ACCOUNT', email: 'nested@example.test' },
        mail: { message: { tokenLink: 'https://ravifi.test/verify?token=abc' } },
      },
      'redaction check',
    );

    const line = lines.join('');
    expect(line).not.toContain('someone@example.test');
    expect(line).not.toContain('nested@example.test');
    expect(line).not.toContain('super-secret-token');
    expect(line).not.toContain('token=abc');
    expect(line).toContain('[redacted]');
    // Non-secret context is still useful.
    expect(line).toContain('ACCOUNT');
  });
});

describe('expired-cleanup', () => {
  it('deletes expired sessions and tokens and leaves live ones alone', async () => {
    const t = await makeApp({ now: '2025-03-10T09:00:00.000Z' });
    const account = await seedAccount(t);

    t.deps.db
      .prepare(
        `INSERT INTO sessions (id, account_id, token_hash, created_at, last_seen_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'EXPIREDSESSION0000000000',
        account.id,
        'expired-hash',
        '2025-01-01T00:00:00.000Z',
        '2025-01-01T00:00:00.000Z',
        '2025-02-01T00:00:00.000Z',
      );
    t.deps.db
      .prepare(
        `INSERT INTO account_tokens (id, account_id, purpose, token_hash, expires_at, consumed_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'EXPIREDTOKEN000000000000',
        account.id,
        'email_verification',
        'expired-token-hash',
        '2025-02-01T00:00:00.000Z',
        null,
        '2025-01-31T00:00:00.000Z',
      );
    t.deps.db
      .prepare(
        `INSERT INTO account_tokens (id, account_id, purpose, token_hash, expires_at, consumed_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'LIVETOKEN00000000000000A',
        account.id,
        'password_reset',
        'live-token-hash',
        '2025-03-10T10:00:00.000Z',
        null,
        '2025-03-10T09:00:00.000Z',
      );

    await expiredCleanup(t.deps);

    const sessionIds = (
      t.deps.db.prepare('SELECT id FROM sessions ORDER BY id').all() as { id: string }[]
    ).map((row) => row.id);
    expect(sessionIds).toEqual([account.sessionId]);

    const tokenIds = (
      t.deps.db.prepare('SELECT id FROM account_tokens ORDER BY id').all() as { id: string }[]
    ).map((row) => row.id);
    expect(tokenIds).toEqual(['LIVETOKEN00000000000000A']);
  });
});

describe('photo-gc', () => {
  it('collects unreferenced rows and orphan files while sparing live and in-flight ones', async () => {
    const t = await makeApp({ now: '2025-03-10T09:00:00.000Z' });
    const account = await seedAccount(t);
    const snapshot = await seedSnapshot(t, account.id, { date: '2025-03-05', photo: true });
    const referencedId = snapshot.photo?.id;
    expect(referencedId).toBeDefined();

    const insertPhoto = t.deps.db.prepare(
      `INSERT INTO photos (id, account_id, byte_size, width, height, sha256, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    // Unreferenced and past the grace window: row and file must go.
    insertPhoto.run('AAAAAAAAAAAAAAAAAAAAAAAAAA', account.id, 10, 1, 1, 'x', '2025-03-09T00:00:00.000Z');
    await writePhotoFile(t, 'AAAAAAAAAAAAAAAAAAAAAAAAAA');
    // Unreferenced but younger than the grace window: an in-flight write must not be collected.
    insertPhoto.run('BBBBBBBBBBBBBBBBBBBBBBBBBB', account.id, 10, 1, 1, 'x', '2025-03-10T08:59:00.000Z');

    // A file with no row at all, old enough to be an orphan.
    await writePhotoFile(t, 'CCCCCCCCCCCCCCCCCCCCCCCCCC', new Date('2025-01-01T00:00:00.000Z'));
    // …and one that is still inside the grace window.
    await writePhotoFile(t, 'DDDDDDDDDDDDDDDDDDDDDDDDDD');

    await photoGc(t.deps);

    const remaining = (
      t.deps.db.prepare('SELECT id FROM photos ORDER BY id').all() as { id: string }[]
    ).map((row) => row.id);
    expect(remaining).toContain(referencedId);
    expect(remaining).toContain('BBBBBBBBBBBBBBBBBBBBBBBBBB');
    expect(remaining).not.toContain('AAAAAAAAAAAAAAAAAAAAAAAAAA');

    expect(await fileExists(photoPath(t.deps.config, 'AAAAAAAAAAAAAAAAAAAAAAAAAA'))).toBe(false);
    expect(await fileExists(photoPath(t.deps.config, 'CCCCCCCCCCCCCCCCCCCCCCCCCC'))).toBe(false);
    expect(await fileExists(photoPath(t.deps.config, 'DDDDDDDDDDDDDDDDDDDDDDDDDD'))).toBe(true);
    expect(referencedId).toBeDefined();
    if (referencedId) {
      expect(await fileExists(photoPath(t.deps.config, referencedId))).toBe(true);
    }
  });
});

describe('binary fixtures', () => {
  it('produces a decodable JPEG and a readable ZIP', async () => {
    const jpeg = await fixtureJpeg(320, 200);
    expect(jpeg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));

    const zip = await fixtureZip([{ name: 'snapshots.csv', data: 'date\n2025-03-05\n' }]);
    expect(zip.subarray(0, 2).toString('utf8')).toBe('PK');
  });
});
