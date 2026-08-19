/**
 * `GET /api/public/profiles/:username` — `functional/06-public-experience-and-pwa.md`
 * § Profile privacy, § Public-profile URL and discovery, § Public-profile content.
 *
 * The two properties worth defending here are the projection's *contents* (nothing from the
 * account row may appear) and the *uniformity* of the failure: private, unknown and deleted must
 * be indistinguishable byte for byte, or the URL space becomes a way to ask whether an account
 * exists.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { ROBOTS_TAG } from '../src/lib/security-headers.js';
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

function profileUrl(username: string): string {
  return `/api/public/profiles/${encodeURIComponent(username)}`;
}

describe('public profile', () => {
  it('serves username, project and the newest-first snapshot list while the profile is public', async () => {
    const t = await makeApp();
    const owner = await seedAccount(t, { username: 'nico', profilePublic: true });
    await seedProject(t, owner.id, { name: 'Ravifi 100', startDate: '2025-01-01', durationDays: 100 });
    await seedSnapshot(t, owner.id, { date: '2025-01-01', weightKg: '81.4', pullUps: 3, photo: true });
    await seedSnapshot(t, owner.id, { date: '2025-02-01', notesMarkdown: '## Week five' });

    const response = await t.app.inject({ method: 'GET', url: profileUrl('nico') });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.username).toBe('nico');
    expect(body.project).toEqual({
      id: expect.any(String),
      name: 'Ravifi 100',
      startDate: '2025-01-01',
      durationDays: 100,
      firstDate: '2025-01-01',
      lastDate: '2025-04-10',
    });
    expect(body.snapshots.map((s: { date: string }) => s.date)).toEqual(['2025-02-01', '2025-01-01']);
    expect(body.snapshots[0].notesMarkdown).toBe('## Week five');
    // A photo-less snapshot is present with a null photo, not hidden (`functional/06`).
    expect(body.snapshots[0].photo).toBeNull();
    expect(body.snapshots[1].photo).toMatchObject({ url: expect.stringMatching(/^\/api\/photos\//) });
    // Blank stays blank: "not tested" is null, never a sentinel.
    expect(body.snapshots[1].pushUps).toBeNull();
    expect(body.snapshots[1].weightKg).toBe('81.4');
  });

  it('exposes exactly three keys and never a single account field', async () => {
    const t = await makeApp();
    const owner = await seedAccount(t, {
      username: 'nico',
      email: 'private-address@example.test',
      profilePublic: true,
    });
    await seedProject(t, owner.id);
    await seedSnapshot(t, owner.id, { date: '2025-01-02' });

    const response = await t.app.inject({ method: 'GET', url: profileUrl('nico') });

    expect(Object.keys(response.json()).sort()).toEqual(['project', 'snapshots', 'username']);
    for (const forbidden of [
      'private-address@example.test',
      'email',
      'passwordHash',
      'profilePublic',
      'emailVerified',
    ]) {
      expect(response.body).not.toContain(forbidden);
    }
  });

  it('matches the username case-insensitively and needs no session', async () => {
    const t = await makeApp();
    const owner = await seedAccount(t, { username: 'NicoP', profilePublic: true });
    await seedProject(t, owner.id);

    const mixedCase = await t.app.inject({ method: 'GET', url: profileUrl('nIcOp') });

    expect(mixedCase.statusCode).toBe(200);
    // The display form is returned, not the lookup key.
    expect(mixedCase.json().username).toBe('NicoP');
  });

  it('shows a signed-in stranger exactly what a signed-out visitor sees', async () => {
    const t = await makeApp();
    const owner = await seedAccount(t, { username: 'nico', profilePublic: true });
    await seedProject(t, owner.id);
    await seedSnapshot(t, owner.id, { date: '2025-01-03' });
    const stranger = await seedAccount(t, { username: 'someoneelse' });

    const anonymous = await t.app.inject({ method: 'GET', url: profileUrl('nico') });
    const signedIn = await t.app.inject({
      method: 'GET',
      url: profileUrl('nico'),
      headers: { cookie: stranger.cookie },
    });

    expect(signedIn.body).toBe(anonymous.body);
  });

  it('carries the API no-store and noindex headers', async () => {
    const t = await makeApp();
    const owner = await seedAccount(t, { username: 'nico', profilePublic: true });
    await seedProject(t, owner.id);

    const response = await t.app.inject({ method: 'GET', url: profileUrl('nico') });

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-robots-tag']).toBe(ROBOTS_TAG);
  });
});

describe('public profile unavailability', () => {
  it('answers private, missing and deleted with byte-identical 404s', async () => {
    const t = await makeApp();

    const priv = await seedAccount(t, { username: 'privateone', profilePublic: false });
    await seedProject(t, priv.id);

    const deleted = await seedAccount(t, { username: 'deletedone', profilePublic: true });
    await seedProject(t, deleted.id);
    await seedSnapshot(t, deleted.id, { date: '2025-01-04' });
    t.deps.repos.accounts.deleteById(deleted.id);

    const noProject = await seedAccount(t, { username: 'projectless', profilePublic: true });

    const responses = await Promise.all(
      ['privateone', 'nobodyhere', 'deletedone', 'projectless', 'AlsoMissing'].map((username) =>
        t.app.inject({ method: 'GET', url: profileUrl(username) }),
      ),
    );

    expect(noProject.id).toBeTruthy();
    for (const response of responses) {
      expect(response.statusCode).toBe(404);
      expect(response.body).toBe(responses[0]?.body);
      expect(response.json().error.code).toBe('not_found');
      // No branch may name the reason.
      expect(response.body).not.toMatch(/private|deleted|project/i);
    }
  });

  it('answers a malformed username the same way as a missing one', async () => {
    const t = await makeApp();

    const missing = await t.app.inject({ method: 'GET', url: profileUrl('nobodyhere') });
    // Reserved, over-long and otherwise unacceptable names must not reveal themselves as
    // "invalid" — that would still be an oracle over the username space.
    const reserved = await t.app.inject({ method: 'GET', url: profileUrl('admin') });
    const tooLong = await t.app.inject({ method: 'GET', url: profileUrl('n'.repeat(200)) });
    const punctuated = await t.app.inject({ method: 'GET', url: profileUrl('not a username!') });

    for (const response of [reserved, tooLong, punctuated]) {
      expect(response.statusCode).toBe(404);
      expect(response.body).toBe(missing.body);
    }
  });

  it('stops serving the moment the owner switches back to private', async () => {
    const t = await makeApp();
    const owner = await seedAccount(t, { username: 'nico', profilePublic: true });
    await seedProject(t, owner.id);

    expect((await t.app.inject({ method: 'GET', url: profileUrl('nico') })).statusCode).toBe(200);

    t.deps.repos.accounts.updateProfileVisibility(owner.id, false);

    expect((await t.app.inject({ method: 'GET', url: profileUrl('nico') })).statusCode).toBe(404);
  });

  it('does not redirect an old username to the new one', async () => {
    const t = await makeApp();
    const owner = await seedAccount(t, { username: 'oldname', profilePublic: true });
    await seedProject(t, owner.id);

    t.deps.repos.accounts.updateUsername(owner.id, 'newname');

    const old = await t.app.inject({ method: 'GET', url: profileUrl('oldname') });
    const current = await t.app.inject({ method: 'GET', url: profileUrl('newname') });

    expect(old.statusCode).toBe(404);
    expect(old.headers.location).toBeUndefined();
    expect(current.statusCode).toBe(200);
  });
});
