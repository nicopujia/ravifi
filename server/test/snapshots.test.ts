/**
 * `/api/snapshots` — `functional/03-snapshots.md` over the contract of
 * `architecture/04-api-contract.md` § Snapshots.
 *
 * Photos are real JPEGs and go through the real `sharp` processor and the real file store: the
 * point of the create/replace/delete tests is which files exist on disk afterwards, which a
 * stubbed processor could not show (`architecture/13-testing-strategy.md` § Layer 2).
 */

import { afterEach, describe, expect, it } from 'vitest';
import type {
  ApiErrorBody,
  SnapshotDto,
  SnapshotInput,
  SnapshotResponse,
  SnapshotsResponse,
} from '@ravifi/shared';
import {
  createTestApp,
  fixtureJpeg,
  seedAccount,
  seedSnapshot,
  signedInHeaders,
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

function body<T>(payload: string): T {
  return JSON.parse(payload) as T;
}

/* ------------------------------------------------------------------ *
 * Multipart request building
 * ------------------------------------------------------------------ */

const BOUNDARY = 'ravifitestboundary8f2c';

interface MultipartPart {
  name: string;
  value?: string;
  file?: Buffer;
  filename?: string;
  contentType?: string;
}

/** Hand-rolled so the tests exercise the real content-type parser rather than a helper. */
function multipart(parts: MultipartPart[]): { payload: Buffer; contentType: string } {
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const disposition =
      part.file === undefined
        ? `form-data; name="${part.name}"`
        : `form-data; name="${part.name}"; filename="${part.filename ?? 'photo.jpg'}"`;
    const headers =
      part.file === undefined
        ? `Content-Disposition: ${disposition}\r\n\r\n`
        : `Content-Disposition: ${disposition}\r\nContent-Type: ${part.contentType ?? 'image/jpeg'}\r\n\r\n`;
    chunks.push(Buffer.from(`--${BOUNDARY}\r\n${headers}`, 'utf8'));
    chunks.push(part.file ?? Buffer.from(part.value ?? '', 'utf8'));
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }
  chunks.push(Buffer.from(`--${BOUNDARY}--\r\n`, 'utf8'));
  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${BOUNDARY}`,
  };
}

const BLANK_INPUT: SnapshotInput = {
  date: '2025-01-10',
  weightKg: null,
  pullUps: null,
  pushUps: null,
  pistolSquatsLeft: null,
  pistolSquatsRight: null,
  runSeconds: null,
  notesMarkdown: null,
};

function input(overrides: Partial<SnapshotInput> = {}): SnapshotInput {
  return { ...BLANK_INPUT, ...overrides };
}

interface SaveOptions {
  payload?: unknown;
  /** Omit for "no photo part"; `null` sends an empty file part, as an untouched file input does. */
  photo?: Buffer | null;
  rawPayload?: string;
}

async function save(
  t: TestApp,
  account: SeededAccount,
  method: 'POST' | 'PATCH',
  url: string,
  options: SaveOptions = {},
) {
  const parts: MultipartPart[] = [
    { name: 'payload', value: options.rawPayload ?? JSON.stringify(options.payload ?? input()) },
  ];
  if (options.photo !== undefined) {
    parts.push({ name: 'photo', file: options.photo ?? Buffer.alloc(0) });
  }
  const form = multipart(parts);
  return t.app.inject({
    method,
    url,
    headers: { ...signedInHeaders(account), 'content-type': form.contentType },
    payload: form.payload,
  });
}

async function setUp(): Promise<{ t: TestApp; account: SeededAccount }> {
  const t = await makeApp();
  const account = await seedAccount(t, { verified: true });
  return { t, account };
}

/* ------------------------------------------------------------------ *
 * Create
 * ------------------------------------------------------------------ */

describe('POST /api/snapshots', () => {
  it('creates a snapshot with its processed photo', async () => {
    const { t, account } = await setUp();

    const response = await save(t, account, 'POST', '/api/snapshots', {
      payload: input({ date: '2025-01-10', weightKg: '82.4', pullUps: 12, runSeconds: 285 }),
      photo: await fixtureJpeg(800, 600),
    });

    expect(response.statusCode).toBe(201);
    const { snapshot } = body<SnapshotResponse>(response.payload);
    expect(snapshot).toMatchObject({
      date: '2025-01-10',
      weightKg: '82.4',
      pullUps: 12,
      runSeconds: 285,
    });
    expect(snapshot.photo).not.toBeNull();
    expect(snapshot.photo?.url).toBe(`/api/photos/${snapshot.photo?.id ?? ''}`);
    expect(snapshot.photo?.width).toBe(800);
    expect(snapshot.photo?.height).toBe(600);
    // The bytes are really in the store, not just in a row.
    expect(await t.deps.media.exists(snapshot.photo?.id ?? '')).toBe(true);
  });

  it('stores a blank metric as null and a tested zero as 0', async () => {
    const { t, account } = await setUp();

    const response = await save(t, account, 'POST', '/api/snapshots', {
      payload: input({ pullUps: 0, pushUps: null, pistolSquatsLeft: 0, pistolSquatsRight: null }),
      photo: await fixtureJpeg(),
    });

    expect(response.statusCode).toBe(201);
    const { snapshot } = body<SnapshotResponse>(response.payload);
    expect(snapshot.pullUps).toBe(0);
    expect(snapshot.pushUps).toBeNull();
    expect(snapshot.pistolSquatsLeft).toBe(0);
    expect(snapshot.pistolSquatsRight).toBeNull();

    // "Not tested" is SQL NULL, never a sentinel.
    const row = t.deps.db
      .prepare('SELECT pull_ups, push_ups FROM snapshots WHERE id = ?')
      .get(snapshot.id) as { pull_ups: number | null; push_ups: number | null };
    expect(row.pull_ups).toBe(0);
    expect(row.push_ups).toBeNull();
  });

  it('creates a snapshot from a weight alone, with or without an empty photo part', async () => {
    const { t, account } = await setUp();

    for (const [date, photo] of [
      ['2025-03-01', undefined],
      // An untouched file input sends an empty part; that is still "no photo".
      ['2025-03-02', null],
    ] as const) {
      const response = await save(t, account, 'POST', '/api/snapshots', {
        payload: input({ date, weightKg: '82.4' }),
        photo,
      });
      expect(response.statusCode).toBe(201);
      const { snapshot } = body<SnapshotResponse>(response.payload);
      expect(snapshot.photo).toBeNull();
      expect(snapshot.weightKg).toBe('82.4');
    }
  });

  it('accepts a tested zero or a note alone, and refuses a snapshot that records nothing', async () => {
    const { t, account } = await setUp();
    const post = (payload: object) => save(t, account, 'POST', '/api/snapshots', { payload });

    expect((await post(input({ date: '2025-03-01', pullUps: 0 }))).statusCode).toBe(201);
    expect((await post(input({ date: '2025-03-02', notesMarkdown: 'Rest.' }))).statusCode).toBe(201);

    const nothing = await post(input({ date: '2025-03-03' }));
    expect(nothing.statusCode).toBe(409);
    expect(body<ApiErrorBody>(nothing.payload).error.code).toBe('snapshot_empty');
    expect(t.deps.repos.snapshots.listDates(account.id)).not.toContain('2025-03-03');
  });

  it('refuses an edit that would leave a photo-less snapshot with nothing in it', async () => {
    const { t, account } = await setUp();
    const seeded = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: false });
    const path = `/api/snapshots/${seeded.id}`;
    const payload = input({ date: '2025-01-09' });

    const emptied = await save(t, account, 'PATCH', path, { payload });
    expect(emptied.statusCode).toBe(409);
    expect(body<ApiErrorBody>(emptied.payload).error.code).toBe('snapshot_empty');
  });

  it('accepts any calendar date and rejects a date that does not exist', async () => {
    const { t, account } = await setUp();

    for (const date of ['1999-12-31', '2024-02-29', '2031-07-04']) {
      const response = await save(t, account, 'POST', '/api/snapshots', {
        payload: input({ date }),
        photo: await fixtureJpeg(),
      });
      expect(response.statusCode).toBe(201);
      expect(body<SnapshotResponse>(response.payload).snapshot.date).toBe(date);
    }

    const response = await save(t, account, 'POST', '/api/snapshots', {
      payload: input({ date: '2025-02-29' }),
      photo: await fixtureJpeg(),
    });
    expect(response.statusCode).toBe(400);
    const { error } = body<ApiErrorBody>(response.payload);
    expect(error.code).toBe('validation_failed');
    expect(error.fields).toEqual({ date: 'date_invalid_format' });
  });

  it('never merges or overwrites a taken date', async () => {
    const { t, account } = await setUp();
    const existing = await seedSnapshot(t, account.id, { date: '2025-02-02', pullUps: 5 });

    const response = await save(t, account, 'POST', '/api/snapshots', {
      payload: input({ date: '2025-02-02', pullUps: 99 }),
      photo: await fixtureJpeg(),
    });

    expect(response.statusCode).toBe(409);
    const { error } = body<ApiErrorBody>(response.payload);
    expect(error.code).toBe('snapshot_date_conflict');
    expect(error.details).toEqual({ snapshotId: existing.id, date: '2025-02-02' });
    // The occupant is untouched and no second row appeared.
    expect(t.deps.repos.snapshots.findById(account.id, existing.id)?.pullUps).toBe(5);
    expect(t.deps.repos.snapshots.countByAccount(account.id)).toBe(1);
  });

  it('rejects a non-canonical weight with the shared field code', async () => {
    const { t, account } = await setUp();

    const response = await save(t, account, 'POST', '/api/snapshots', {
      payload: { ...input(), weightKg: '82.40' },
      photo: await fixtureJpeg(),
    });

    expect(response.statusCode).toBe(400);
    expect(body<ApiErrorBody>(response.payload).error.fields).toEqual({
      weightKg: 'weight_invalid_format',
    });
  });

  it('rejects a payload part that is not JSON, and a request that is not multipart', async () => {
    const { t, account } = await setUp();

    const broken = await save(t, account, 'POST', '/api/snapshots', {
      rawPayload: '{not json',
      photo: await fixtureJpeg(),
    });
    expect(broken.statusCode).toBe(400);
    expect(body<ApiErrorBody>(broken.payload).error.fields).toEqual({ payload: 'payload_invalid' });

    const json = await t.app.inject({
      method: 'POST',
      url: '/api/snapshots',
      headers: signedInHeaders(account),
      payload: input(),
    });
    expect(json.statusCode).toBe(400);
    expect(body<ApiErrorBody>(json.payload).error.code).toBe('validation_failed');
  });

  it('rejects an image the processor cannot decode', async () => {
    const { t, account } = await setUp();

    const response = await save(t, account, 'POST', '/api/snapshots', {
      photo: Buffer.from('this is not an image at all', 'utf8'),
    });

    expect(response.statusCode).toBe(422);
    expect(body<ApiErrorBody>(response.payload).error.code).toBe('photo_unprocessable');
  });
});

/* ------------------------------------------------------------------ *
 * Read
 * ------------------------------------------------------------------ */

describe('GET /api/snapshots', () => {
  it('returns the complete list newest first, notes included, without pagination', async () => {
    const { t, account } = await setUp();
    await seedSnapshot(t, account.id, { date: '2025-01-05', notesMarkdown: '# First' });
    await seedSnapshot(t, account.id, { date: '2025-03-05' });
    await seedSnapshot(t, account.id, { date: '2025-02-05' });

    const response = await t.app.inject({
      method: 'GET',
      url: '/api/snapshots',
      headers: signedInHeaders(account),
    });

    expect(response.statusCode).toBe(200);
    const { snapshots } = body<SnapshotsResponse>(response.payload);
    expect(snapshots.map((s: SnapshotDto) => s.date)).toEqual([
      '2025-03-05',
      '2025-02-05',
      '2025-01-05',
    ]);
    expect(snapshots.at(-1)?.notesMarkdown).toBe('# First');
  });

  it('never leaks another account’s snapshot, as a 404 rather than a 403', async () => {
    const { t, account } = await setUp();
    const stranger = await seedAccount(t, { verified: true });
    const theirs = await seedSnapshot(t, stranger.id, { date: '2025-01-09' });

    const response = await t.app.inject({
      method: 'GET',
      url: `/api/snapshots/${theirs.id}`,
      headers: signedInHeaders(account),
    });

    expect(response.statusCode).toBe(404);
    expect(body<ApiErrorBody>(response.payload).error.code).toBe('not_found');
  });

  it('returns one snapshot by id', async () => {
    const { t, account } = await setUp();
    const seeded = await seedSnapshot(t, account.id, { date: '2025-01-09', pushUps: 30 });

    const response = await t.app.inject({
      method: 'GET',
      url: `/api/snapshots/${seeded.id}`,
      headers: signedInHeaders(account),
    });

    expect(response.statusCode).toBe(200);
    expect(body<SnapshotResponse>(response.payload).snapshot).toMatchObject({
      id: seeded.id,
      date: '2025-01-09',
      pushUps: 30,
    });
  });
});

/* ------------------------------------------------------------------ *
 * Update
 * ------------------------------------------------------------------ */

describe('PATCH /api/snapshots/:snapshotId', () => {
  it('saves metrics without a photo part when the snapshot already has one', async () => {
    const { t, account } = await setUp();
    const seeded = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: true });
    const photoId = seeded.photo?.id ?? '';

    const response = await save(t, account, 'PATCH', `/api/snapshots/${seeded.id}`, {
      payload: input({ date: '2025-01-09', pullUps: 14, notesMarkdown: 'felt strong' }),
    });

    expect(response.statusCode).toBe(200);
    const { snapshot } = body<SnapshotResponse>(response.payload);
    expect(snapshot.pullUps).toBe(14);
    expect(snapshot.notesMarkdown).toBe('felt strong');
    // The photo is kept, id and file alike.
    expect(snapshot.photo?.id).toBe(photoId);
    expect(await t.deps.media.exists(photoId)).toBe(true);
  });

  it('saves a photo-less imported snapshot without a photo part, and it stays photo-less', async () => {
    const { t, account } = await setUp();
    const imported = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: false });
    expect(imported.photo).toBeNull();

    // An untouched file input sends an empty part, which means the same as no part at all.
    for (const [pullUps, photo] of [
      [3, undefined],
      [4, null],
    ] as const) {
      const response = await save(t, account, 'PATCH', `/api/snapshots/${imported.id}`, {
        payload: input({ date: '2025-01-09', pullUps }),
        photo,
      });

      expect(response.statusCode).toBe(200);
      expect(body<SnapshotResponse>(response.payload).snapshot).toMatchObject({
        pullUps,
        photo: null,
      });
      expect(t.deps.repos.snapshots.findById(account.id, imported.id)?.pullUps).toBe(pullUps);
    }
  });

  it('gives a photo-less snapshot its first photo when one is supplied', async () => {
    const { t, account } = await setUp();
    const imported = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: false });

    const response = await save(t, account, 'PATCH', `/api/snapshots/${imported.id}`, {
      payload: input({ date: '2025-01-09', pullUps: 3 }),
      photo: await fixtureJpeg(),
    });

    expect(response.statusCode).toBe(200);
    const { snapshot } = body<SnapshotResponse>(response.payload);
    expect(snapshot.pullUps).toBe(3);
    expect(snapshot.photo).not.toBeNull();
    expect(await t.deps.media.exists(snapshot.photo?.id ?? '')).toBe(true);
  });

  it('replaces a photo commit-first, then unlinks the previous file', async () => {
    const { t, account } = await setUp();
    const seeded = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: true });
    const oldPhotoId = seeded.photo?.id ?? '';
    expect(await t.deps.media.exists(oldPhotoId)).toBe(true);

    const response = await save(t, account, 'PATCH', `/api/snapshots/${seeded.id}`, {
      payload: input({ date: '2025-01-09' }),
      photo: await fixtureJpeg(1024, 768),
    });

    expect(response.statusCode).toBe(200);
    const { snapshot } = body<SnapshotResponse>(response.payload);
    const newPhotoId = snapshot.photo?.id ?? '';
    // Photo ids are immutable, so a replacement is a new id and a new URL.
    expect(newPhotoId).not.toBe(oldPhotoId);
    expect(snapshot.photo?.width).toBe(1024);
    expect(await t.deps.media.exists(newPhotoId)).toBe(true);
    // Row gone and file gone, in that order.
    expect(t.deps.repos.photos.findById(account.id, oldPhotoId)).toBeUndefined();
    expect(await t.deps.media.exists(oldPhotoId)).toBe(false);
  });

  it('moves a snapshot to a free date', async () => {
    const { t, account } = await setUp();
    const seeded = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: true });

    const response = await save(t, account, 'PATCH', `/api/snapshots/${seeded.id}`, {
      payload: input({ date: '2025-02-20' }),
    });

    expect(response.statusCode).toBe(200);
    expect(body<SnapshotResponse>(response.payload).snapshot.date).toBe('2025-02-20');
    expect(t.deps.repos.snapshots.listDates(account.id)).toEqual(['2025-02-20']);
  });

  it('refuses to move a snapshot onto an occupied date', async () => {
    const { t, account } = await setUp();
    const moving = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: true });
    const occupant = await seedSnapshot(t, account.id, { date: '2025-02-20', photo: true });

    const response = await save(t, account, 'PATCH', `/api/snapshots/${moving.id}`, {
      payload: input({ date: '2025-02-20' }),
    });

    expect(response.statusCode).toBe(409);
    const { error } = body<ApiErrorBody>(response.payload);
    expect(error.code).toBe('snapshot_date_conflict');
    expect(error.details).toEqual({ snapshotId: occupant.id, date: '2025-02-20' });
    expect(t.deps.repos.snapshots.findById(account.id, moving.id)?.date).toBe('2025-01-09');
  });

  it('rejects an invalid date and never leaves the old photo unlinked', async () => {
    const { t, account } = await setUp();
    const seeded = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: true });
    const photoId = seeded.photo?.id ?? '';

    const response = await save(t, account, 'PATCH', `/api/snapshots/${seeded.id}`, {
      payload: input({ date: '2025-02-30' }),
      photo: await fixtureJpeg(),
    });

    expect(response.statusCode).toBe(400);
    expect(body<ApiErrorBody>(response.payload).error.fields).toEqual({ date: 'date_invalid_format' });
    expect(await t.deps.media.exists(photoId)).toBe(true);
  });

  it('answers 404 for another account’s snapshot id', async () => {
    const { t, account } = await setUp();
    const stranger = await seedAccount(t, { verified: true });
    const theirs = await seedSnapshot(t, stranger.id, { date: '2025-01-09', photo: true });

    const response = await save(t, account, 'PATCH', `/api/snapshots/${theirs.id}`, {
      payload: input({ date: '2025-01-09' }),
      photo: await fixtureJpeg(),
    });

    expect(response.statusCode).toBe(404);
    expect(body<ApiErrorBody>(response.payload).error.code).toBe('not_found');
  });
});

/* ------------------------------------------------------------------ *
 * Delete
 * ------------------------------------------------------------------ */

describe('DELETE /api/snapshots/:snapshotId', () => {
  it('removes the snapshot, its photo row and its file', async () => {
    const { t, account } = await setUp();
    const seeded = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: true });
    const photoId = seeded.photo?.id ?? '';

    const response = await t.app.inject({
      method: 'DELETE',
      url: `/api/snapshots/${seeded.id}`,
      headers: signedInHeaders(account),
    });

    expect(response.statusCode).toBe(204);
    expect(response.payload).toBe('');
    expect(t.deps.repos.snapshots.findById(account.id, seeded.id)).toBeUndefined();
    expect(t.deps.repos.photos.findById(account.id, photoId)).toBeUndefined();
    expect(await t.deps.media.exists(photoId)).toBe(false);
  });

  it('deletes a photo-less imported snapshot', async () => {
    const { t, account } = await setUp();
    const imported = await seedSnapshot(t, account.id, { date: '2025-01-09', photo: false });

    const response = await t.app.inject({
      method: 'DELETE',
      url: `/api/snapshots/${imported.id}`,
      headers: signedInHeaders(account),
    });

    expect(response.statusCode).toBe(204);
    expect(t.deps.repos.snapshots.findById(account.id, imported.id)).toBeUndefined();
  });

  it('answers 404 for another account’s snapshot and leaves it alone', async () => {
    const { t, account } = await setUp();
    const stranger = await seedAccount(t, { verified: true });
    const theirs = await seedSnapshot(t, stranger.id, { date: '2025-01-09', photo: true });

    const response = await t.app.inject({
      method: 'DELETE',
      url: `/api/snapshots/${theirs.id}`,
      headers: signedInHeaders(account),
    });

    expect(response.statusCode).toBe(404);
    expect(t.deps.repos.snapshots.findById(stranger.id, theirs.id)).toBeDefined();
    expect(await t.deps.media.exists(theirs.photo?.id ?? '')).toBe(true);
  });
});
