/**
 * `GET /api/photos/:photoId` — the serving and authorization rules of
 * `architecture/07-photos-and-media.md` § Serving and authorization and the response headers of
 * `architecture/04-api-contract.md` § Media.
 *
 * The authorization order is checked one branch at a time, and every denial is asserted to be the
 * same uniform `404`: private, deleted and unreferenced must be indistinguishable
 * (`architecture/10-security-and-privacy.md` § Authorization enforcement points).
 */

import { afterEach, describe, expect, it } from 'vitest';
import type { ApiErrorBody } from '@ravifi/shared';
import {
  createTestApp,
  seedAccount,
  seedProject,
  seedSnapshot,
  type SeededAccount,
  type TestApp,
} from './helpers/index.js';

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

interface Owner {
  t: TestApp;
  account: SeededAccount;
  photoId: string;
  snapshotId: string;
}

/** An account with a project, one snapshot and one stored photo. */
async function seedOwner(t: TestApp, profilePublic: boolean): Promise<Owner> {
  const account = await seedAccount(t, { verified: true, profilePublic });
  await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 100 });
  const snapshot = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: true });
  const photoId = snapshot.photo?.id;
  if (photoId === undefined) throw new Error('seedSnapshot did not attach a photo');
  return { t, account, photoId, snapshotId: snapshot.id };
}

function get(t: TestApp, photoId: string, headers: Record<string, string> = {}) {
  return t.app.inject({ method: 'GET', url: `/api/photos/${photoId}`, headers });
}

function expectUniform404(response: { statusCode: number; payload: string }): void {
  expect(response.statusCode).toBe(404);
  const parsed = JSON.parse(response.payload) as ApiErrorBody;
  expect(parsed.error.code).toBe('not_found');
  // No branch of the decision may be readable from the response.
  expect(parsed.error.details).toBeUndefined();
  expect(parsed.error.fields).toBeUndefined();
}

describe('the owner path', () => {
  it('streams the stored JPEG with the caching and robots headers of the contract', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, false);

    const response = await get(t, owner.photoId, { cookie: owner.account.cookie });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('image/jpeg');
    expect(response.headers['cache-control']).toBe('private, max-age=0, must-revalidate');
    expect(response.headers['x-robots-tag']).toBe('noindex, nofollow');
    // The ETag is the content hash of the stored file.
    const photo = t.deps.repos.photos.findById(owner.account.id, owner.photoId);
    expect(response.headers.etag).toBe(`"${photo?.sha256 ?? ''}"`);
    expect(response.rawPayload.byteLength).toBe(photo?.byteSize);
    // A real JPEG: SOI marker.
    expect(response.rawPayload.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  });

  it('answers 304 to a matching If-None-Match, weak or strong', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, false);
    const first = await get(t, owner.photoId, { cookie: owner.account.cookie });
    const etag = String(first.headers.etag);

    for (const header of [etag, `W/${etag}`, `"other", ${etag}`, '*']) {
      const response = await get(t, owner.photoId, {
        cookie: owner.account.cookie,
        'if-none-match': header,
      });
      expect(response.statusCode).toBe(304);
      expect(response.headers.etag).toBe(etag);
      expect(response.headers['cache-control']).toBe('private, max-age=0, must-revalidate');
    }
  });

  it('answers 200 to a non-matching If-None-Match', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, false);

    const response = await get(t, owner.photoId, {
      cookie: owner.account.cookie,
      'if-none-match': '"a-different-hash"',
    });

    expect(response.statusCode).toBe(200);
  });

  it('serves the owner even when the photo is no longer referenced by a snapshot', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, false);
    // Detach without deleting the photo row, as an orphan awaiting `photo-gc` would be.
    t.deps.db.prepare('UPDATE snapshots SET photo_id = NULL WHERE id = ?').run(owner.snapshotId);

    const response = await get(t, owner.photoId, { cookie: owner.account.cookie });

    expect(response.statusCode).toBe(200);
  });
});

describe('the public path', () => {
  it('serves an anonymous visitor while the owning profile is public', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, true);

    const response = await get(t, owner.photoId);

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('image/jpeg');
  });

  it('takes a visibility change into account on the very next request', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, true);
    expect((await get(t, owner.photoId)).statusCode).toBe(200);

    t.deps.repos.accounts.updateProfileVisibility(owner.account.id, false);

    expectUniform404(await get(t, owner.photoId));
    // The owner still sees it: only the public branch closed.
    expect((await get(t, owner.photoId, { cookie: owner.account.cookie })).statusCode).toBe(200);
  });

  it('hides a public account’s photo that no snapshot references', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, true);
    t.deps.db.prepare('DELETE FROM snapshots WHERE id = ?').run(owner.snapshotId);

    expectUniform404(await get(t, owner.photoId));
  });
});

describe('the denied paths all look alike', () => {
  it('answers 404 to an anonymous visitor when the profile is private', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, false);

    expectUniform404(await get(t, owner.photoId));
  });

  it('answers 404, not 403, to another signed-in account', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, false);
    const stranger = await seedAccount(t, { verified: true });

    expectUniform404(await get(t, owner.photoId, { cookie: stranger.cookie }));
  });

  it('answers 404 for an unknown photo id', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, true);

    expectUniform404(await get(t, t.deps.ids.ulid(), { cookie: owner.account.cookie }));
  });

  it('answers 404 for a deleted photo', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, true);
    const cookie = owner.account.cookie;
    t.deps.db.prepare('DELETE FROM snapshots WHERE id = ?').run(owner.snapshotId);
    t.deps.repos.photos.deleteById(owner.account.id, owner.photoId);

    expectUniform404(await get(t, owner.photoId, { cookie }));
    expectUniform404(await get(t, owner.photoId));
  });

  it('answers 404 when the row survives but the bytes do not', async () => {
    const t = await makeApp();
    const owner = await seedOwner(t, true);
    await t.deps.media.unlink(owner.photoId);

    expectUniform404(await get(t, owner.photoId, { cookie: owner.account.cookie }));
    expectUniform404(await get(t, owner.photoId));
  });
});
