/**
 * Username changes, profile visibility and the destructive deletion flow
 * (`functional/02-accounts-projects-and-data.md` § Username changes, § Account deletion;
 * `architecture/10-security-and-privacy.md` § Account deletion).
 */

import { afterEach, describe, expect, it } from 'vitest';
import { CLIENT_HEADER, CLIENT_HEADER_VALUE, SESSION_COOKIE } from '@ravifi/shared';
import { createTestApp, seedAccount, seedProject, seedSnapshot, signedInHeaders, type TestApp } from './helpers/index.js';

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

const CLIENT: Record<string, string> = { [CLIENT_HEADER]: CLIENT_HEADER_VALUE };

function countOf(t: TestApp, sql: string, ...params: string[]): number {
  const row = t.deps.db.prepare(sql).get(...params) as { total: number };
  return row.total;
}

describe('PATCH /api/account/username', () => {
  it('moves the account and leaves nothing behind at the old name', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t, { username: 'nadia' });

    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/account/username',
      headers: signedInHeaders(seeded),
      payload: { username: 'Nadia-Ravifi' },
    });

    expect(response.statusCode).toBe(200);
    const account = response.json<{ account: { username: string; publicProfileUrl: string } }>().account;
    expect(account.username).toBe('Nadia-Ravifi');
    expect(account.publicProfileUrl).toBe(`${t.deps.config.publicOrigin}/u/Nadia-Ravifi`);

    // No redirect table, no history row: the account row simply moved.
    expect(t.deps.repos.accounts.findByUsernameLower('nadia')).toBeUndefined();
    expect(t.deps.repos.accounts.findByUsernameLower('nadia-ravifi')?.id).toBe(seeded.id);
    expect(countOf(t, 'SELECT COUNT(*) AS total FROM accounts')).toBe(1);
  });

  it('rejects a username another account already holds, case-insensitively', async () => {
    const t = await makeApp();
    await seedAccount(t, { username: 'taken' });
    const seeded = await seedAccount(t, { username: 'mover' });

    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/account/username',
      headers: signedInHeaders(seeded),
      payload: { username: 'TAKEN' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('username_taken');
    expect(t.deps.repos.accounts.findById(seeded.id)?.username).toBe('mover');
  });

  it("accepts a change of letter case on the account's own name", async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t, { username: 'nadia' });

    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/account/username',
      headers: signedInHeaders(seeded),
      payload: { username: 'Nadia' },
    });

    expect(response.statusCode).toBe(200);
    expect(t.deps.repos.accounts.findById(seeded.id)?.username).toBe('Nadia');
  });

  it('rejects a reserved or malformed username with the shared issue code', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t);

    const reserved = await t.app.inject({
      method: 'PATCH',
      url: '/api/account/username',
      headers: signedInHeaders(seeded),
      payload: { username: 'settings' },
    });
    expect(reserved.statusCode).toBe(400);
    expect(reserved.json<{ error: { fields: Record<string, string> } }>().error.fields['username']).toBe(
      'username_reserved',
    );

    const malformed = await t.app.inject({
      method: 'PATCH',
      url: '/api/account/username',
      headers: signedInHeaders(seeded),
      payload: { username: '-nope-' },
    });
    expect(malformed.json<{ error: { fields: Record<string, string> } }>().error.fields['username']).toBe(
      'username_invalid',
    );
  });

  it('needs a session', async () => {
    const t = await makeApp();
    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/account/username',
      headers: CLIENT,
      payload: { username: 'anybody' },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('unauthenticated');
  });
});

describe('PATCH /api/account/profile-visibility', () => {
  it('publishes and unpublishes the profile', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t);

    const published = await t.app.inject({
      method: 'PATCH',
      url: '/api/account/profile-visibility',
      headers: signedInHeaders(seeded),
      payload: { isPublic: true },
    });
    expect(published.statusCode).toBe(200);
    expect(published.json<{ account: { profilePublic: boolean } }>().account.profilePublic).toBe(true);
    expect(t.deps.repos.accounts.findById(seeded.id)?.profilePublic).toBe(true);

    const hidden = await t.app.inject({
      method: 'PATCH',
      url: '/api/account/profile-visibility',
      headers: signedInHeaders(seeded),
      payload: { isPublic: false },
    });
    expect(hidden.json<{ account: { profilePublic: boolean } }>().account.profilePublic).toBe(false);
    expect(t.deps.repos.accounts.findById(seeded.id)?.profilePublic).toBe(false);
  });

  it('rejects a non-boolean flag', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t);

    const response = await t.app.inject({
      method: 'PATCH',
      url: '/api/account/profile-visibility',
      headers: signedInHeaders(seeded),
      payload: { isPublic: 'yes' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { fields: Record<string, string> } }>().error.fields['isPublic']).toBe(
      'is_public_invalid',
    );
  });
});

describe('GET /api/session projection', () => {
  it('reports hasProject and never exposes the password hash', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t);

    const before = await t.app.inject({ method: 'GET', url: '/api/session', headers: { cookie: seeded.cookie } });
    expect(before.json<{ account: { hasProject: boolean } }>().account.hasProject).toBe(false);
    expect(before.body).not.toContain('$argon2');

    await seedProject(t, seeded.id);

    const after = await t.app.inject({ method: 'GET', url: '/api/session', headers: { cookie: seeded.cookie } });
    expect(after.json<{ account: { hasProject: boolean } }>().account.hasProject).toBe(true);
  });
});

describe('POST /api/account/delete', () => {
  async function seedFullAccount(t: TestApp) {
    const seeded = await seedAccount(t, { username: 'nadia', password: 'the current password' });
    await seedProject(t, seeded.id);
    const snapshot = await seedSnapshot(t, seeded.id, { date: '2025-01-05', photo: true });
    const photoId = snapshot.photo?.id;
    if (!photoId) throw new Error('the seeded snapshot has no photo');
    return { seeded, snapshot, photoId };
  }

  it('removes the account, its rows and its photo files, then clears the cookie', async () => {
    const t = await makeApp();
    const { seeded, photoId } = await seedFullAccount(t);
    expect(await t.deps.media.exists(photoId)).toBe(true);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/account/delete',
      headers: signedInHeaders(seeded),
      payload: { password: 'the current password', usernameConfirmation: 'nadia' },
    });

    expect(response.statusCode).toBe(204);
    const cleared = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE);
    expect(cleared?.value).toBe('');

    expect(countOf(t, 'SELECT COUNT(*) AS total FROM accounts WHERE id = ?', seeded.id)).toBe(0);
    expect(countOf(t, 'SELECT COUNT(*) AS total FROM projects WHERE account_id = ?', seeded.id)).toBe(0);
    expect(countOf(t, 'SELECT COUNT(*) AS total FROM photos WHERE account_id = ?', seeded.id)).toBe(0);
    expect(countOf(t, 'SELECT COUNT(*) AS total FROM sessions WHERE account_id = ?', seeded.id)).toBe(0);
    expect(countOf(t, 'SELECT COUNT(*) AS total FROM snapshots')).toBe(0);
    // No tombstone and no archive table: the row is simply gone.
    expect(countOf(t, 'SELECT COUNT(*) AS total FROM accounts')).toBe(0);
    expect(await t.deps.media.exists(photoId)).toBe(false);

    const afterwards = await t.app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: seeded.cookie },
    });
    expect(afterwards.json()).toEqual({ account: null });

    const signIn = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in',
      headers: CLIENT,
      payload: { email: seeded.email, password: 'the current password' },
    });
    expect(signIn.statusCode).toBe(401);
  });

  it('refuses a wrong password and changes nothing', async () => {
    const t = await makeApp();
    const { seeded, photoId } = await seedFullAccount(t);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/account/delete',
      headers: signedInHeaders(seeded),
      payload: { password: 'not the current password', usernameConfirmation: 'nadia' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json<{ error: { code: string } }>().error.code).toBe('invalid_credentials');
    expect(countOf(t, 'SELECT COUNT(*) AS total FROM accounts WHERE id = ?', seeded.id)).toBe(1);
    expect(await t.deps.media.exists(photoId)).toBe(true);
  });

  it('requires the username typed exactly, letter case included', async () => {
    const t = await makeApp();
    const { seeded } = await seedFullAccount(t);

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/account/delete',
      headers: signedInHeaders(seeded),
      payload: { password: 'the current password', usernameConfirmation: 'Nadia' },
    });

    expect(response.statusCode).toBe(400);
    const error = response.json<{ error: { code: string; fields: Record<string, string> } }>().error;
    expect(error.code).toBe('validation_failed');
    expect(error.fields['usernameConfirmation']).toBe('username_confirmation_mismatch');
    expect(countOf(t, 'SELECT COUNT(*) AS total FROM accounts WHERE id = ?', seeded.id)).toBe(1);
  });

  it('needs a session', async () => {
    const t = await makeApp();
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/account/delete',
      headers: CLIENT,
      payload: { password: 'whatever password', usernameConfirmation: 'nadia' },
    });
    expect(response.statusCode).toBe(401);
  });

  it('is available to an account that never verified its address', async () => {
    const t = await makeApp();
    const seeded = await seedAccount(t, { verified: false, username: 'pending', password: 'the current password' });

    const response = await t.app.inject({
      method: 'POST',
      url: '/api/account/delete',
      headers: signedInHeaders(seeded),
      payload: { password: 'the current password', usernameConfirmation: 'pending' },
    });

    expect(response.statusCode).toBe(204);
    expect(countOf(t, 'SELECT COUNT(*) AS total FROM accounts')).toBe(0);
  });
});
