/**
 * `GET|POST|PATCH /api/project` — `functional/02-accounts-projects-and-data.md` § Project setup
 * and § Editing the active project, over the contract of
 * `architecture/04-api-contract.md` § Project.
 *
 * Every request goes through `app.inject()`; no listener is opened
 * (`architecture/13-testing-strategy.md` § Layer 2).
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiErrorBody, ProjectResponse } from '@ravifi/shared';
import { recomputeSchedule } from '../src/services/reminder-hook.js';
import type * as ReminderHook from '../src/services/reminder-hook.js';
import {
  createTestApp,
  seedAccount,
  seedProject,
  seedSnapshot,
  signedInHeaders,
  type SeededAccount,
  type TestApp,
} from './helpers/index.js';

/**
 * The reminder seam of `functional/02` § Editing the active project is observed rather than
 * reimplemented: the project service must call it, and the reminders increment owns what it does.
 */
vi.mock('../src/services/reminder-hook.js', async (importOriginal) => {
  const actual = await importOriginal<typeof ReminderHook>();
  return { ...actual, recomputeSchedule: vi.fn(actual.recomputeSchedule) };
});

const recomputed = vi.mocked(recomputeSchedule);

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  recomputed.mockClear();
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

function body<T>(payload: string): T {
  return JSON.parse(payload) as T;
}

const VALID_PROJECT = { name: 'Ravifi 100', startDate: '2025-01-01', durationDays: 100 };

async function signedIn(t: TestApp): Promise<SeededAccount> {
  return seedAccount(t, { verified: true });
}

describe('GET /api/project', () => {
  it('answers 404 no_active_project before setup', async () => {
    const t = await makeApp();
    const account = await signedIn(t);

    const response = await t.app.inject({
      method: 'GET',
      url: '/api/project',
      headers: signedInHeaders(account),
    });

    expect(response.statusCode).toBe(404);
    expect(body<ApiErrorBody>(response.payload).error.code).toBe('no_active_project');
  });

  it('returns the project with its derived inclusive range', async () => {
    const t = await makeApp();
    const account = await signedIn(t);
    await seedProject(t, account.id, VALID_PROJECT);

    const response = await t.app.inject({
      method: 'GET',
      url: '/api/project',
      headers: signedInHeaders(account),
    });

    expect(response.statusCode).toBe(200);
    expect(body<ProjectResponse>(response.payload).project).toMatchObject({
      name: 'Ravifi 100',
      startDate: '2025-01-01',
      durationDays: 100,
      firstDate: '2025-01-01',
      lastDate: '2025-04-10',
    });
  });

  it('rejects an anonymous caller with 401 and an unverified one with 403', async () => {
    const t = await makeApp();
    const unverified = await seedAccount(t, { verified: false });

    const anonymous = await t.app.inject({ method: 'GET', url: '/api/project' });
    expect(anonymous.statusCode).toBe(401);
    expect(body<ApiErrorBody>(anonymous.payload).error.code).toBe('unauthenticated');

    const response = await t.app.inject({
      method: 'GET',
      url: '/api/project',
      headers: signedInHeaders(unverified),
    });
    expect(response.statusCode).toBe(403);
    expect(body<ApiErrorBody>(response.payload).error.code).toBe('email_unverified');
  });
});

describe('POST /api/project', () => {
  it('creates the single active project and answers 201', async () => {
    const t = await makeApp();
    const account = await signedIn(t);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: VALID_PROJECT,
    });

    expect(response.statusCode).toBe(201);
    const { project } = body<ProjectResponse>(response.payload);
    expect(project).toMatchObject({ ...VALID_PROJECT, lastDate: '2025-04-10' });
    // camelCase reaches the payload; no snake_case column name leaks out.
    expect(Object.keys(project).sort()).toEqual(
      ['durationDays', 'firstDate', 'id', 'lastDate', 'name', 'startDate'].sort(),
    );
  });

  it('answers 409 when the account already has a project', async () => {
    const t = await makeApp();
    const account = await signedIn(t);
    await seedProject(t, account.id, VALID_PROJECT);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { ...VALID_PROJECT, name: 'Second project' },
    });

    expect(response.statusCode).toBe(409);
    // Still exactly one row: the UNIQUE constraint and the check agree.
    expect(t.deps.repos.projects.findByAccountId(account.id)?.name).toBe('Ravifi 100');
  });

  it('rejects an invalid duration with a field issue from the shared schema', async () => {
    const t = await makeApp();
    const account = await signedIn(t);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { ...VALID_PROJECT, durationDays: 0 },
    });

    expect(response.statusCode).toBe(400);
    const { error } = body<ApiErrorBody>(response.payload);
    expect(error.code).toBe('validation_failed');
    expect(error.fields).toEqual({ durationDays: 'duration_invalid' });
  });

  it('rejects a range whose last day leaves the calendar as validation, not as a 500', async () => {
    const t = await makeApp();
    const account = await signedIn(t);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { name: 'Ravifi', startDate: '9999-12-31', durationDays: 100 },
    });

    expect(response.statusCode).toBe(400);
    const { error } = body<ApiErrorBody>(response.payload);
    expect(error.code).toBe('validation_failed');
    expect(error.fields).toEqual({ durationDays: 'duration_invalid' });
  });

  it('rejects a blank name and an unreal date', async () => {
    const t = await makeApp();
    const account = await signedIn(t);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { name: '   ', startDate: '2025-02-30', durationDays: 100 },
    });

    expect(response.statusCode).toBe(400);
    expect(body<ApiErrorBody>(response.payload).error.fields).toEqual({
      name: 'project_name_required',
      startDate: 'date_invalid_format',
    });
  });

  it('rejects a mutating request without the client header', async () => {
    const t = await makeApp();
    const account = await signedIn(t);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/project',
      headers: { cookie: account.cookie },
      payload: VALID_PROJECT,
    });

    expect(response.statusCode).toBe(403);
    expect(body<ApiErrorBody>(response.payload).error.code).toBe('forbidden');
  });
});

describe('PATCH /api/project', () => {
  it('accepts a name-only edit without consulting snapshots', async () => {
    const t = await makeApp();
    const account = await signedIn(t);
    await seedProject(t, account.id, VALID_PROJECT);
    const snapshot = await seedSnapshot(t, account.id, { date: '2025-04-10' });

    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { name: 'Ravifi, renamed' },
    });

    expect(response.statusCode).toBe(200);
    const { project } = body<ProjectResponse>(response.payload);
    expect(project.name).toBe('Ravifi, renamed');
    expect(project.startDate).toBe('2025-01-01');
    expect(project.durationDays).toBe(100);
    // The snapshot is untouched (`functional/02` § Editing the active project).
    expect(t.deps.repos.snapshots.findById(account.id, snapshot.id)?.date).toBe('2025-04-10');
  });

  it('moves the range when no snapshot would fall outside it', async () => {
    const t = await makeApp();
    const account = await signedIn(t);
    await seedProject(t, account.id, VALID_PROJECT);
    await seedSnapshot(t, account.id, { date: '2025-02-01' });

    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { startDate: '2025-01-15', durationDays: 120 },
    });

    expect(response.statusCode).toBe(200);
    expect(body<ProjectResponse>(response.payload).project).toMatchObject({
      startDate: '2025-01-15',
      durationDays: 120,
      lastDate: '2025-05-14',
    });
  });

  it('rejects a start date that would push existing snapshots outside the range', async () => {
    const t = await makeApp();
    const account = await signedIn(t);
    await seedProject(t, account.id, VALID_PROJECT);
    await seedSnapshot(t, account.id, { date: '2025-01-02' });
    await seedSnapshot(t, account.id, { date: '2025-01-05' });
    await seedSnapshot(t, account.id, { date: '2025-03-01' });

    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { startDate: '2025-01-04' },
    });

    expect(response.statusCode).toBe(409);
    const { error } = body<ApiErrorBody>(response.payload);
    expect(error.code).toBe('project_range_conflict');
    expect(error.details).toEqual({ blockingDates: ['2025-01-02'] });
    // Nothing was written.
    expect(t.deps.repos.projects.findByAccountId(account.id)?.startDate).toBe('2025-01-01');
  });

  it('rejects a shortened duration and names every blocking date', async () => {
    const t = await makeApp();
    const account = await signedIn(t);
    await seedProject(t, account.id, VALID_PROJECT);
    await seedSnapshot(t, account.id, { date: '2025-03-01' });
    await seedSnapshot(t, account.id, { date: '2025-04-01' });

    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { durationDays: 30 },
    });

    expect(response.statusCode).toBe(409);
    expect(body<ApiErrorBody>(response.payload).error.details).toEqual({
      blockingDates: ['2025-03-01', '2025-04-01'],
    });
  });

  it('validates the merged project, so a bad patch value is a field issue', async () => {
    const t = await makeApp();
    const account = await signedIn(t);
    await seedProject(t, account.id, VALID_PROJECT);

    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { durationDays: -5 },
    });

    expect(response.statusCode).toBe(400);
    expect(body<ApiErrorBody>(response.payload).error.fields).toEqual({
      durationDays: 'duration_invalid',
    });
  });

  it('answers 404 no_active_project when there is nothing to edit', async () => {
    const t = await makeApp();
    const account = await signedIn(t);

    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { name: 'Nothing yet' },
    });

    expect(response.statusCode).toBe(404);
    expect(body<ApiErrorBody>(response.payload).error.code).toBe('no_active_project');
  });
});

describe('the reminder recompute seam', () => {
  it('runs after a successful create and after a successful edit, and not after a rejection', async () => {
    const t = await makeApp();
    const account = await signedIn(t);

    const created = await t.app.inject({
      method: 'POST',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: VALID_PROJECT,
    });
    expect(created.statusCode).toBe(201);
    expect(recomputed).toHaveBeenCalledTimes(1);
    expect(recomputed.mock.calls[0]?.[1]).toBe(account.id);

    const edited = await t.app.inject({
      method: 'PATCH',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { durationDays: 150 },
    });
    expect(edited.statusCode).toBe(200);
    expect(recomputed).toHaveBeenCalledTimes(2);

    // A name-only edit still reconciles; recomputation is idempotent, so the dates do not move.
    const renamed = await t.app.inject({
      method: 'PATCH',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { name: 'Ravifi, renamed' },
    });
    expect(renamed.statusCode).toBe(200);
    expect(recomputed).toHaveBeenCalledTimes(3);

    await seedSnapshot(t, account.id, { date: '2025-05-01' });
    const rejected = await t.app.inject({
      method: 'PATCH',
      url: '/api/project',
      headers: signedInHeaders(account),
      payload: { durationDays: 30 },
    });
    expect(rejected.statusCode).toBe(409);
    expect(recomputed).toHaveBeenCalledTimes(3);
  });
});
