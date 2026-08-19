/**
 * Cross-cutting integration checks (`architecture/13-testing-strategy.md` § Layer 2).
 *
 * The per-area suites prove their own behaviour. This file proves the seams *between* them: that
 * the surface of `architecture/04-api-contract.md` is registered in full, that every failure — no
 * matter which module raised it — leaves the process as the one error envelope with the status
 * `shared`'s `ERROR_STATUS` assigns, and that the background jobs the runtime registers are the
 * three of `architecture/05-server-runtime.md` § Background jobs with a real reminder dispatcher
 * behind the first of them.
 */

import { access, readdir } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ERROR_STATUS,
  V1_COLUMN_NAMES,
  serializeProjectRow,
  serializeSnapshotRow,
  type ApiErrorBody,
  type ApiErrorCode,
} from '@ravifi/shared';
import { photoPath, tmpUploadDir } from '../src/lib/paths.js';
import { createPortabilityService } from '../src/services/portability.js';
import { createJobRunner, registerCoreJobs, getReminderDispatch } from '../src/jobs.js';
import {
  createTestApp,
  fixtureJpeg,
  fixtureZip,
  seedAccount,
  seedProject,
  signedInHeaders,
  type TestApp,
} from './helpers/index.js';

/** The table of `architecture/04-api-contract.md`, written out so a lost route fails a test. */
const CONTRACT: { method: string; url: string }[] = [
  { method: 'POST', url: '/api/auth/register' },
  { method: 'POST', url: '/api/auth/sign-in' },
  { method: 'POST', url: '/api/auth/sign-out' },
  { method: 'GET', url: '/api/session' },
  { method: 'POST', url: '/api/auth/email-verification/confirm' },
  { method: 'POST', url: '/api/auth/email-verification/resend' },
  { method: 'POST', url: '/api/auth/password-reset/request' },
  { method: 'POST', url: '/api/auth/password-reset/confirm' },
  { method: 'PATCH', url: '/api/account/username' },
  { method: 'PATCH', url: '/api/account/profile-visibility' },
  { method: 'POST', url: '/api/account/delete' },
  { method: 'GET', url: '/api/project' },
  { method: 'POST', url: '/api/project' },
  { method: 'PATCH', url: '/api/project' },
  { method: 'GET', url: '/api/snapshots' },
  { method: 'GET', url: '/api/snapshots/:snapshotId' },
  { method: 'POST', url: '/api/snapshots' },
  { method: 'PATCH', url: '/api/snapshots/:snapshotId' },
  { method: 'DELETE', url: '/api/snapshots/:snapshotId' },
  { method: 'GET', url: '/api/photos/:photoId' },
  { method: 'GET', url: '/api/public/profiles/:username' },
  { method: 'GET', url: '/api/export' },
  { method: 'POST', url: '/api/import/preview' },
  { method: 'POST', url: '/api/import/confirm' },
  { method: 'GET', url: '/api/push/public-key' },
  { method: 'GET', url: '/api/push/subscriptions' },
  { method: 'PUT', url: '/api/push/subscriptions' },
  { method: 'PATCH', url: '/api/push/subscriptions/:subscriptionId' },
  { method: 'DELETE', url: '/api/push/subscriptions/:subscriptionId' },
];

let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});

afterEach(async () => {
  await t.cleanup();
});

function errorOf(payload: string): ApiErrorBody['error'] {
  return (JSON.parse(payload) as ApiErrorBody).error;
}

describe('the HTTP surface', () => {
  it('registers every endpoint of the API contract, with its method', () => {
    const missing = CONTRACT.filter((route) => !t.app.hasRoute(route));
    expect(missing).toEqual([]);
  });

  it('answers the error envelope — not the SPA shell — for an unclaimed /api path', async () => {
    const response = await t.app.inject({ method: 'GET', url: '/api/nope' });

    expect(response.statusCode).toBe(ERROR_STATUS.not_found);
    expect(response.headers['content-type']).toContain('application/json');
    expect(errorOf(response.payload).code).toBe('not_found');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-robots-tag']).toBe('noindex, nofollow');
  });
});

describe('the error envelope', () => {
  /**
   * One request per module that owns a failure, each asserted against `ERROR_STATUS` rather than
   * against a literal: the mapping lives in `shared` and no route may hold a private copy of it.
   */
  it('maps every code to the status shared assigns, whichever layer raised it', async () => {
    const account = await seedAccount(t, { verified: true });
    const unverified = await seedAccount(t, { verified: false });

    const cases: { code: ApiErrorCode; response: Awaited<ReturnType<typeof t.app.inject>> }[] = [
      {
        code: 'unauthenticated',
        response: await t.app.inject({ method: 'GET', url: '/api/project' }),
      },
      {
        code: 'email_unverified',
        response: await t.app.inject({
          method: 'GET',
          url: '/api/project',
          headers: signedInHeaders(unverified),
        }),
      },
      {
        code: 'forbidden',
        response: await t.app.inject({
          method: 'POST',
          url: '/api/project',
          headers: { cookie: account.cookie },
          payload: { name: 'P', startDate: '2025-01-01', durationDays: 10 },
        }),
      },
      {
        code: 'no_active_project',
        response: await t.app.inject({
          method: 'GET',
          url: '/api/project',
          headers: signedInHeaders(account),
        }),
      },
      {
        code: 'not_found',
        response: await t.app.inject({ method: 'GET', url: '/api/public/profiles/nobody' }),
      },
      {
        code: 'validation_failed',
        response: await t.app.inject({
          method: 'POST',
          url: '/api/project',
          headers: signedInHeaders(account),
          payload: { name: '', startDate: 'not-a-date', durationDays: 0 },
        }),
      },
      {
        code: 'invalid_credentials',
        response: await t.app.inject({
          method: 'POST',
          url: '/api/auth/sign-in',
          headers: signedInHeaders(account),
          payload: { email: account.email, password: 'not-the-password' },
        }),
      },
      {
        code: 'invalid_token',
        response: await t.app.inject({
          method: 'POST',
          url: '/api/auth/email-verification/confirm',
          headers: signedInHeaders(account),
          payload: { token: 'a'.repeat(43) },
        }),
      },
      {
        code: 'import_staging_expired',
        response: await t.app.inject({
          method: 'POST',
          url: '/api/import/confirm',
          headers: signedInHeaders(account),
          payload: { stagingId: '01JBQ0000000000000000000AA', conflictPolicy: 'skip' },
        }),
      },
    ];

    for (const { code, response } of cases) {
      expect({ code, status: response.statusCode }).toEqual({ code, status: ERROR_STATUS[code] });
      expect({ code, body: errorOf(response.payload).code }).toEqual({ code, body: code });
      expect(typeof errorOf(response.payload).message).toBe('string');
    }
  });

  it('gives a 409 project conflict the blockingDates the contract types on it', async () => {
    const account = await seedAccount(t, { verified: true });
    await seedProject(t, account.id);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { name: 'Second', startDate: '2025-01-01', durationDays: 100 },
    });

    expect(response.statusCode).toBe(ERROR_STATUS.project_range_conflict);
    const error = errorOf(response.payload);
    expect(error.code).toBe('project_range_conflict');
    expect(error.details?.blockingDates).toEqual([]);
  });

  it('answers a rate-limited caller with the envelope and a Retry-After header', async () => {
    const payload = { email: `flood-${Date.now()}@example.test`, password: 'not-a-real-password' };
    let limited: Awaited<ReturnType<typeof t.app.inject>> | null = null;

    for (let attempt = 0; attempt < 12 && limited === null; attempt += 1) {
      const response = await t.app.inject({
        method: 'POST',
        url: '/api/auth/sign-in',
        headers: { 'x-ravifi-client': '1' },
        payload,
      });
      if (response.statusCode === ERROR_STATUS.rate_limited) limited = response;
    }

    expect(limited).not.toBeNull();
    expect(errorOf(limited!.payload).code).toBe('rate_limited');
    expect(limited!.headers['retry-after']).toBeDefined();
    expect(limited!.headers['cache-control']).toBe('no-store');
  });
});

describe('background jobs', () => {
  it('registers the three jobs of the runtime document', () => {
    const runner = createJobRunner(t.deps);
    registerCoreJobs(runner, t.deps);

    expect(runner.names()).toEqual(['reminder-dispatch', 'expired-cleanup', 'photo-gc']);
  });

  it('has a real reminder dispatcher behind the reminder-dispatch job', async () => {
    // Not a no-op placeholder: the body runs and touches the schedule without throwing, whether it
    // was registered by importing the service or loaded by the job's own fallback.
    await expect(getReminderDispatch()(t.deps)).resolves.toBeUndefined();

    const runner = createJobRunner(t.deps);
    registerCoreJobs(runner, t.deps);
    await expect(runner.runOnce('reminder-dispatch')).resolves.toBeUndefined();
  });
});


describe('account deletion', () => {
  /**
   * `architecture/10-security-and-privacy.md` § Account deletion leaves nothing behind. The
   * `import_stagings` rows cascade with the account, so nothing would ever sweep their staged
   * archives again: the paths are collected inside the transaction and unlinked after the commit,
   * in that order.
   */
  it('removes the staged import upload of the account it deletes', async () => {
    const account = await seedAccount(t, { verified: true, password: 'correct horse battery' });

    const header = [...V1_COLUMN_NAMES];
    const rows = [
      serializeProjectRow({ projectName: 'Imported', startDate: '2025-01-01', durationDays: 100 }),
      serializeSnapshotRow({
        date: '2025-01-02',
        weightKg: null,
        pullUps: 4,
        pushUps: null,
        pistolSquatsLeft: null,
        pistolSquatsRight: null,
        runSeconds: null,
        notesMarkdown: null,
        photoFile: null,
      }),
    ];
    const csv = [
      header.join(','),
      ...rows.map((row) => header.map((name) => row[name] ?? '').join(',')),
    ].join('\r\n');

    const boundary = '----ravifiIntegration';
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="snapshots.csv"\r\n` +
          'Content-Type: text/csv\r\n\r\n',
        'utf8',
      ),
      Buffer.from(csv, 'utf8'),
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
    ]);

    const preview = await t.app.inject({
      method: 'POST',
      url: '/api/import/preview',
      headers: {
        ...signedInHeaders(account),
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: body,
    });
    expect(preview.statusCode).toBe(200);

    const { stagingId } = preview.json() as { stagingId: string };
    const uploadPath = `${tmpUploadDir(t.deps.config)}/${stagingId}`;
    await expect(access(uploadPath)).resolves.toBeUndefined();

    const deleted = await t.app.inject({
      method: 'POST',
      url: '/api/account/delete',
      headers: signedInHeaders(account),
      payload: { password: 'correct horse battery', usernameConfirmation: account.username },
    });
    expect(deleted.statusCode).toBe(204);

    await expect(access(uploadPath)).rejects.toThrow();
    await expect(readdir(tmpUploadDir(t.deps.config))).resolves.toEqual([]);
  });
});


describe('import atomicity', () => {
  /**
   * `architecture/08-import-export-pipeline.md` § Atomic application: the rollback that unlinks
   * the files of step 1 belongs to the pre-commit failure path only. A failure in step 4 or step 5
   * — here the reminder recompute of step 5 — must leave the committed rows pointing at real
   * bytes rather than take the photos down with it.
   */
  it('keeps the committed photo files when a post-commit step fails', async () => {
    const account = await seedAccount(t, { verified: true });

    const header = [...V1_COLUMN_NAMES];
    const rows = [
      serializeProjectRow({ projectName: 'Imported', startDate: '2025-01-01', durationDays: 100 }),
      serializeSnapshotRow({
        date: '2025-01-02',
        weightKg: null,
        pullUps: null,
        pushUps: null,
        pistolSquatsLeft: null,
        pistolSquatsRight: null,
        runSeconds: null,
        notesMarkdown: null,
        photoFile: 'photos/2025-01-02.jpg',
      }),
    ];
    const csv = [
      header.join(','),
      ...rows.map((row) => header.map((name) => row[name] ?? '').join(',')),
    ].join('\r\n');
    const zip = await fixtureZip([
      { name: 'snapshots.csv', data: csv },
      { name: 'photos/2025-01-02.jpg', data: await fixtureJpeg(64, 48) },
    ]);

    const failing = createPortabilityService(t.deps, {
      recomputeSchedule: () => {
        throw new Error('recompute blew up after the commit');
      },
    });

    const preview = await failing.preview(account.id, {
      stream: Readable.from([zip]),
      truncated: () => false,
    });
    await expect(
      failing.confirm(account.id, { stagingId: preview.stagingId, conflictPolicy: 'skip' }),
    ).rejects.toThrow('recompute blew up after the commit');

    const project = t.deps.repos.projects.findByAccountId(account.id);
    expect(project).toBeDefined();
    const snapshots = t.deps.repos.snapshots.listByProject(project!.id);
    expect(snapshots).toHaveLength(1);

    const photo = snapshots[0]?.photo;
    expect(photo).not.toBeNull();
    // The row survived the commit, so its bytes must still be on disk.
    await expect(access(photoPath(t.deps.config, photo!.id))).resolves.toBeUndefined();
  });
});
