/**
 * `GET /api/export` — the streaming ZIP of `functional/07-import-export.md` § Export behavior.
 */

import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'csv-parse/sync';
import yauzl from 'yauzl';
import { V1_COLUMN_NAMES, photoPathForDate } from '@ravifi/shared';
import {
  createTestApp,
  seedAccount,
  seedProject,
  seedSnapshot,
  signedInHeaders,
  type TestApp,
} from './helpers/index.js';
import { photoPath } from '../src/lib/paths.js';

/** Reads a ZIP produced by the exporter back into `entry name -> bytes`. */
function readZip(buffer: Buffer): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (openError, zipfile) => {
      if (openError || !zipfile) {
        reject(openError ?? new Error('unreadable zip'));
        return;
      }
      const entries = new Map<string, Buffer>();
      zipfile.on('entry', (entry: yauzl.Entry) => {
        zipfile.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            reject(streamError ?? new Error('unreadable entry'));
            return;
          }
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('end', () => {
            entries.set(entry.fileName, Buffer.concat(chunks));
            zipfile.readEntry();
          });
        });
      });
      zipfile.on('end', () => resolve(entries));
      zipfile.on('error', reject);
      zipfile.readEntry();
    });
  });
}

/** `snapshots.csv` as a list of header-keyed records, plus the raw header row. */
function readCsv(bytes: Buffer): { header: string[]; records: Record<string, string>[] } {
  const rows = parse(bytes.toString('utf8'), { bom: true }) as string[][];
  const [header = [], ...dataRows] = rows;
  const records = dataRows.map((values) => {
    const record: Record<string, string> = {};
    header.forEach((name, position) => {
      record[name] = values[position] ?? '';
    });
    return record;
  });
  return { header, records };
}

function columnOf(record: Record<string, string>, index: number): string {
  const name = V1_COLUMN_NAMES[index];
  return name === undefined ? '' : (record[name] ?? '');
}

const RECORD_TYPE = 1;
const PROJECT_NAME = 2;
const SNAPSHOT_DATE = 5;
const PULL_UPS = 7;
const NOTES = 12;
const PHOTO_FILE = 13;

describe('GET /api/export', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp({ now: '2025-06-15T10:00:00.000Z' });
  });

  afterEach(async () => {
    await t.cleanup();
  });

  it('streams a ZIP holding the header, the project row and every snapshot row ascending', async () => {
    const account = await seedAccount(t, { username: 'ravi' });
    await seedProject(t, account.id, { name: 'Ravifi 100', startDate: '2025-01-01', durationDays: 100 });
    await seedSnapshot(t, account.id, { date: '2025-02-01', pullUps: 5 });
    await seedSnapshot(t, account.id, { date: '2025-01-10', pullUps: 0, notesMarkdown: 'first, "real" day\nsecond line' });

    const response = await t.app.inject({ method: 'GET', url: '/api/export', headers: signedInHeaders(account) });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/zip');
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="ravifi-ravi-2025-06-15.zip"',
    );

    const entries = await readZip(response.rawPayload);
    expect([...entries.keys()]).toEqual(['snapshots.csv']);

    const csv = readCsv(entries.get('snapshots.csv') ?? Buffer.alloc(0));
    expect(csv.header).toEqual([...V1_COLUMN_NAMES]);
    expect(csv.records).toHaveLength(3);

    const [projectRow, first, second] = csv.records;
    expect(columnOf(projectRow ?? {}, RECORD_TYPE)).toBe('project');
    expect(columnOf(projectRow ?? {}, PROJECT_NAME)).toBe('Ravifi 100');
    // Ascending by date, whatever order the rows were written in.
    expect(columnOf(first ?? {}, SNAPSHOT_DATE)).toBe('2025-01-10');
    expect(columnOf(second ?? {}, SNAPSHOT_DATE)).toBe('2025-02-01');
    // A tested zero survives as `0`; it is never a blank.
    expect(columnOf(first ?? {}, PULL_UPS)).toBe('0');
    expect(columnOf(first ?? {}, NOTES)).toBe('first, "real" day\nsecond line');
  });

  it('adds each photo under photos/<date>.jpg with the stored bytes unchanged', async () => {
    const account = await seedAccount(t);
    await seedProject(t, account.id, { startDate: '2025-01-01', durationDays: 100 });
    const snapshot = await seedSnapshot(t, account.id, { date: '2025-01-05', photo: true });
    const photoId = snapshot.photo?.id ?? '';

    const response = await t.app.inject({ method: 'GET', url: '/api/export', headers: signedInHeaders(account) });
    const entries = await readZip(response.rawPayload);

    const archived = entries.get(photoPathForDate('2025-01-05'));
    expect(archived).toBeDefined();
    // No re-encode on the way out: that is what makes a re-import a byte-identical restore.
    expect(archived?.equals(await readFile(photoPath(t.deps.config, photoId)))).toBe(true);

    const csv = readCsv(entries.get('snapshots.csv') ?? Buffer.alloc(0));
    expect(columnOf(csv.records[1] ?? {}, PHOTO_FILE)).toBe('photos/2025-01-05.jpg');
  });

  it('exports an empty project as a valid CSV holding only the project row', async () => {
    const account = await seedAccount(t);
    await seedProject(t, account.id, { name: 'Fresh start' });

    const response = await t.app.inject({ method: 'GET', url: '/api/export', headers: signedInHeaders(account) });

    expect(response.statusCode).toBe(200);
    const entries = await readZip(response.rawPayload);
    expect([...entries.keys()]).toEqual(['snapshots.csv']);
    const csv = readCsv(entries.get('snapshots.csv') ?? Buffer.alloc(0));
    expect(csv.header).toEqual([...V1_COLUMN_NAMES]);
    expect(csv.records).toHaveLength(1);
    expect(columnOf(csv.records[0] ?? {}, RECORD_TYPE)).toBe('project');
  });

  it('never lets an account field into the archive', async () => {
    const account = await seedAccount(t, { username: 'privacy', email: 'privacy@example.test' });
    await seedProject(t, account.id);
    await seedSnapshot(t, account.id, { date: '2025-01-02' });

    const response = await t.app.inject({ method: 'GET', url: '/api/export', headers: signedInHeaders(account) });
    const entries = await readZip(response.rawPayload);
    const text = (entries.get('snapshots.csv') ?? Buffer.alloc(0)).toString('utf8');

    expect(text).not.toContain('privacy@example.test');
    expect(text).not.toContain(account.account.passwordHash);
  });

  it('answers 404 no_active_project when the account has no project', async () => {
    const account = await seedAccount(t);
    const response = await t.app.inject({ method: 'GET', url: '/api/export', headers: signedInHeaders(account) });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('no_active_project');
  });

  it('limits exports to ten an hour per account, not per address', async () => {
    const owner = await seedAccount(t);
    await seedProject(t, owner.id);
    const other = await seedAccount(t);
    await seedProject(t, other.id);

    let last = 0;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      last = (
        await t.app.inject({ method: 'GET', url: '/api/export', headers: signedInHeaders(owner) })
      ).statusCode;
    }
    expect(last).toBe(429);

    // A second owner behind the same address keeps their own budget.
    const neighbour = await t.app.inject({
      method: 'GET',
      url: '/api/export',
      headers: signedInHeaders(other),
    });
    expect(neighbour.statusCode).toBe(200);
  });

  it('requires a session and a verified address', async () => {
    const anonymous = await t.app.inject({ method: 'GET', url: '/api/export' });
    expect(anonymous.statusCode).toBe(401);

    const unverified = await seedAccount(t, { verified: false });
    await seedProject(t, unverified.id);
    const response = await t.app.inject({
      method: 'GET',
      url: '/api/export',
      headers: signedInHeaders(unverified),
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('email_unverified');
  });
});
