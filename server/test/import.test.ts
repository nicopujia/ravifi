/**
 * `POST /api/import/preview` and `POST /api/import/confirm` — the staged, re-validated, atomic
 * import of `functional/07-import-export.md` and `architecture/08-import-export-pipeline.md`.
 */

import { access, readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import yauzl from 'yauzl';
import {
  V1_COLUMN_NAMES,
  photoPathForDate,
  serializeSnapshotRow,
  type ConflictPolicy,
  type CsvSnapshotRow,
  type DateString,
  type ImportPreview,
  type ImportResult,
  type SnapshotDto,
} from '@ravifi/shared';
import {
  createTestApp,
  fixtureJpeg,
  fixtureZip,
  seedAccount,
  seedSnapshot,
  signedInHeaders,
  type SeededAccount,
  type TestApp,
} from './helpers/index.js';
import { photoPath } from '../src/lib/paths.js';
import { listStoredPhotos } from '../src/media/index.js';

/* ------------------------------------------------------------------ *
 * CSV, ZIP and multipart fixtures
 * ------------------------------------------------------------------ */

/** Column names come from the shared schema; a second literal list would be a defect. */
function col(index: number): string {
  const name = V1_COLUMN_NAMES[index];
  if (name === undefined) throw new Error(`no column at index ${index}`);
  return name;
}

const WEIGHT = col(3);
const PULL_UPS = col(4);
const PHOTO_FILE = col(10);

type CsvRecord = Record<string, string>;

const BLANK_SNAPSHOT: Omit<CsvSnapshotRow, 'date'> = {
  weightKg: null,
  pullUps: null,
  pushUps: null,
  pistolSquatsLeft: null,
  pistolSquatsRight: null,
  runSeconds: null,
  notesMarkdown: null,
  photoFile: null,
};

function snapshotRow(
  date: DateString,
  values: Partial<Omit<CsvSnapshotRow, 'date'>> = {},
  overrides: CsvRecord = {},
): CsvRecord {
  return { ...serializeSnapshotRow({ date, ...BLANK_SNAPSHOT, ...values }), ...overrides };
}

function quote(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Serializes records to CSV text. `header` and `eol` are open so the decode and header stages can
 * be exercised with a reordered header, a missing column, or LF line endings.
 */
function buildCsv(
  records: CsvRecord[],
  options: { header?: string[]; eol?: string; blankLineAfter?: number } = {},
): string {
  const header = options.header ?? [...V1_COLUMN_NAMES];
  const eol = options.eol ?? '\r\n';
  const lines = [header.map(quote).join(',')];
  records.forEach((record, position) => {
    lines.push(header.map((name) => quote(record[name] ?? '')).join(','));
    if (options.blankLineAfter === position) lines.push('');
  });
  return `${lines.join(eol)}${eol}`;
}

interface MultipartBody {
  payload: Buffer;
  headers: Record<string, string>;
}

function multipart(data: Buffer, filename: string, contentType: string): MultipartBody {
  const boundary = `----ravifi${Math.random().toString(16).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    payload: Buffer.concat([head, data, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

async function postPreview(
  t: TestApp,
  account: SeededAccount,
  data: Buffer | string,
  options: { filename?: string; contentType?: string } = {},
) {
  const body = multipart(
    typeof data === 'string' ? Buffer.from(data, 'utf8') : data,
    options.filename ?? 'snapshots.csv',
    options.contentType ?? 'text/csv',
  );
  return t.app.inject({
    method: 'POST',
    url: '/api/import/preview',
    headers: { ...signedInHeaders(account), ...body.headers },
    payload: body.payload,
  });
}

async function postConfirm(
  t: TestApp,
  account: SeededAccount,
  stagingId: string,
  conflictPolicy: ConflictPolicy,
) {
  return t.app.inject({
    method: 'POST',
    url: '/api/import/confirm',
    headers: signedInHeaders(account),
    payload: { stagingId, conflictPolicy },
  });
}

/** Preview then confirm in one step, asserting the preview succeeded. */
async function importFile(
  t: TestApp,
  account: SeededAccount,
  data: Buffer | string,
  policy: ConflictPolicy,
  options: { filename?: string; contentType?: string } = {},
): Promise<{ preview: ImportPreview; status: number; body: { result?: ImportResult } }> {
  const previewResponse = await postPreview(t, account, data, options);
  expect(previewResponse.statusCode).toBe(200);
  const previewBody = previewResponse.json() as { stagingId: string; preview: ImportPreview };
  const confirmResponse = await postConfirm(t, account, previewBody.stagingId, policy);
  return {
    preview: previewBody.preview,
    status: confirmResponse.statusCode,
    body: confirmResponse.json() as { result?: ImportResult },
  };
}

function snapshotsOf(t: TestApp, accountId: string): Record<string, unknown>[] {
  return t.deps.db
    .prepare(
      `SELECT * FROM snapshots WHERE account_id = ? ORDER BY snapshot_date ASC`,
    )
    .all(accountId) as Record<string, unknown>[];
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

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

/* ------------------------------------------------------------------ *
 * Tests
 * ------------------------------------------------------------------ */

describe('import', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp({ now: '2025-06-15T10:00:00.000Z' });
  });

  afterEach(async () => {
    await t.cleanup();
  });

  describe('preview', () => {
    it('counts the rows and addresses each invalid one by its physical CSV line', async () => {
      const account = await seedAccount(t);
      const csv = buildCsv(
        [
          snapshotRow('2025-01-02', { pullUps: 4 }),
          snapshotRow('2025-01-03', {}, { [WEIGHT]: 'heavy' }),
          snapshotRow('2025-01-04', { notesMarkdown: 'line one\nline two' }),
          snapshotRow('2025-01-05'),
        ],
        // A blank physical line after the first row is ignored but still occupies line 3.
        { blankLineAfter: 0 },
      );

      const response = await postPreview(t, account, csv);
      expect(response.statusCode).toBe(200);
      const body = response.json() as { stagingId: string; expiresAt: string; preview: ImportPreview };

      expect(body.preview.kind).toBe('csv');
      expect(body.preview.counts).toEqual({
        totalRows: 4,
        validRows: 3,
        invalidRows: 1,
        newDates: 3,
        conflicts: 0,
        photosPresent: 0,
        photosMissing: 3,
      });
      // Header is line 1, first snapshot line 2, blank line 3, second snapshot line 4.
      expect(body.preview.invalidRows).toEqual([
        { rowNumber: 4, issues: [{ field: 'weightKg', code: 'weight_invalid_format' }] },
      ]);
      // The staged row is confirmable for thirty minutes.
      expect(body.expiresAt).toBe('2025-06-15T10:30:00.000Z');
      expect(body.stagingId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    });

    it('invalidates every row of a duplicated date, with no file-order winner', async () => {
      const account = await seedAccount(t);
      const csv = buildCsv([
        snapshotRow('2025-01-02', { pullUps: 1 }),
        snapshotRow('2025-01-03', { pullUps: 2 }),
        snapshotRow('2025-01-02', { pullUps: 3 }),
      ]);

      const body = (await postPreview(t, account, csv)).json() as { preview: ImportPreview };
      expect(body.preview.counts.validRows).toBe(1);
      expect(body.preview.counts.invalidRows).toBe(2);
      expect(body.preview.invalidRows.map((row) => row.rowNumber)).toEqual([2, 4]);
      for (const row of body.preview.invalidRows) {
        expect(row.issues).toEqual([{ field: 'date', code: 'snapshot_date_duplicated' }]);
      }
    });

    it('rejects a non-blank photo_file in a bare CSV, because there is no payload to resolve', async () => {
      const account = await seedAccount(t);
      const csv = buildCsv([
        snapshotRow('2025-01-02', {}, { [PHOTO_FILE]: photoPathForDate('2025-01-02') }),
      ]);

      const body = (await postPreview(t, account, csv)).json() as { preview: ImportPreview };
      expect(body.preview.counts.validRows).toBe(0);
      expect(body.preview.invalidRows).toEqual([
        { rowNumber: 2, issues: [{ field: 'photoFile', code: 'photo_not_supported_in_csv' }] },
      ]);
    });

    it('accepts a reordered header with unknown extra columns, LF endings and a BOM', async () => {
      const account = await seedAccount(t);
      const reordered = [...V1_COLUMN_NAMES].reverse();
      const csv = buildCsv(
        [
          { ...snapshotRow('2025-01-02', { pullUps: 7 }), extra: 'ignored' },
        ],
        { header: [...reordered, 'extra'], eol: '\n' },
      );

      const body = (await postPreview(t, account, `\uFEFF${csv}`)).json() as { preview: ImportPreview };
      expect(body.preview.counts.validRows).toBe(1);
      expect(body.preview.counts.invalidRows).toBe(0);
    });

    it('rejects the file, and stages nothing, when a required header is missing', async () => {
      const account = await seedAccount(t);
      const header = [...V1_COLUMN_NAMES].filter((name) => name !== PULL_UPS);
      const csv = buildCsv([snapshotRow('2025-01-02')], { header });

      const response = await postPreview(t, account, csv);
      expect(response.statusCode).toBe(422);
      const error = response.json().error as { code: string; details: { reason: string; columns: string[] } };
      expect(error.code).toBe('import_file_invalid');
      expect(error.details.reason).toBe('headers_missing');
      expect(error.details.columns).toEqual([PULL_UPS]);

      const staged = t.deps.db.prepare('SELECT COUNT(*) AS n FROM import_stagings').get() as { n: number };
      expect(staged.n).toBe(0);
    });

    it('rejects a ZIP with no root snapshots.csv, and an empty upload', async () => {
      const account = await seedAccount(t);
      const zip = await fixtureZip([{ name: 'photos/2025-01-02.jpg', data: await fixtureJpeg(16, 16) }]);

      const noCsv = await postPreview(t, account, zip, { filename: 'x.zip', contentType: 'application/zip' });
      expect(noCsv.statusCode).toBe(422);
      expect((noCsv.json().error as { details: { reason: string } }).details.reason).toBe(
        'zip_missing_snapshots_csv',
      );

      const empty = await postPreview(t, account, Buffer.alloc(0));
      expect(empty.statusCode).toBe(422);
      expect((empty.json().error as { details: { reason: string } }).details.reason).toBe('file_empty');
    });

    it('sniffs the payload by magic bytes rather than trusting the declared content type', async () => {
      const account = await seedAccount(t);
      const zip = await fixtureZip([
        { name: 'snapshots.csv', data: buildCsv([snapshotRow('2025-01-02')]) },
      ]);

      // The client claims text/csv; the bytes say ZIP, and the bytes win.
      const body = (await postPreview(t, account, zip, { contentType: 'text/csv' })).json() as {
        preview: ImportPreview;
      };
      expect(body.preview.kind).toBe('zip');
    });

    it('answers payload_too_large above the configured import limit', async () => {
      const small = await createTestApp({ config: { maxImportBytes: 256 } });
      try {
        const account = await seedAccount(small);
        const csv = buildCsv([
          ...Array.from({ length: 40 }, (_, index) =>
            snapshotRow(`2025-01-${String(index + 2).padStart(2, '0')}`),
          ),
        ]);

        const response = await postPreview(small, account, csv);
        expect(response.statusCode).toBe(413);
        expect(response.json().error.code).toBe('payload_too_large');
        const staged = small.deps.db.prepare('SELECT COUNT(*) AS n FROM import_stagings').get() as { n: number };
        expect(staged.n).toBe(0);
      } finally {
        await small.cleanup();
      }
    });
  });

  describe('files exported before projects were removed', () => {
    /** The header those versions wrote: three project columns after `record_type`. */
    const OLD_HEADER = [
      ...V1_COLUMN_NAMES.slice(0, 2),
      'project_name',
      'project_start_date',
      'project_duration_days',
      ...V1_COLUMN_NAMES.slice(2),
    ];
    const OLD_PROJECT_ROW: CsvRecord = {
      format_version: '1',
      record_type: 'project',
      project_name: 'Ravifi 100',
      project_start_date: '2025-01-01',
      project_duration_days: '100',
    };

    it('imports their snapshots and ignores the project row and columns', async () => {
      const account = await seedAccount(t);
      const csv = buildCsv(
        [
          OLD_PROJECT_ROW,
          snapshotRow('2025-01-02', { weightKg: '82.4', pullUps: 0 }),
          // Past the last day of that project, which no longer limits anything.
          snapshotRow('2026-08-24', { photoFile: photoPathForDate('2026-08-24') }),
        ],
        { header: OLD_HEADER },
      );
      const zip = await fixtureZip([
        { name: 'snapshots.csv', data: csv },
        { name: photoPathForDate('2026-08-24'), data: await fixtureJpeg(64, 48) },
      ]);

      const outcome = await importFile(t, account, zip, 'skip', {
        filename: 'ravifi.zip',
        contentType: 'application/zip',
      });

      expect(outcome.preview.counts).toEqual({
        totalRows: 2,
        validRows: 2,
        invalidRows: 0,
        newDates: 2,
        conflicts: 0,
        photosPresent: 1,
        photosMissing: 1,
      });
      expect(outcome.body.result).toEqual({
        imported: 2,
        replaced: 0,
        conflictSkipped: 0,
        invalidSkipped: 0,
      });
      const rows = snapshotsOf(t, account.id);
      expect(rows.map((row) => row.snapshot_date)).toEqual(['2025-01-02', '2026-08-24']);
      expect(rows[0]).toMatchObject({ weight_kg: '82.4', pull_ups: 0, photo_id: null });
      expect(rows[1]?.photo_id).not.toBeNull();
    });

    it('still addresses an invalid row by its physical line, past the project row', async () => {
      const account = await seedAccount(t);
      const csv = buildCsv([OLD_PROJECT_ROW, snapshotRow('2025-01-02', {}, { [WEIGHT]: 'heavy' })], {
        header: OLD_HEADER,
      });

      const body = (await postPreview(t, account, csv)).json() as { preview: ImportPreview };
      expect(body.preview.invalidRows).toEqual([
        { rowNumber: 3, issues: [{ field: 'weightKg', code: 'weight_invalid_format' }] },
      ]);
    });
  });

  describe('photo references in a ZIP', () => {
    it('rejects a parent-directory reference, a missing entry and an undecodable image', async () => {
      const account = await seedAccount(t);
      const csv = buildCsv([
        snapshotRow('2025-01-02', {}, { [PHOTO_FILE]: '../escape.jpg' }),
        snapshotRow('2025-01-03', {}, { [PHOTO_FILE]: 'photos/absent.jpg' }),
        snapshotRow('2025-01-04', {}, { [PHOTO_FILE]: 'photos/broken.jpg' }),
        snapshotRow('2025-01-05', {}, { [PHOTO_FILE]: photoPathForDate('2025-01-05') }),
      ]);
      const zip = await fixtureZip([
        { name: 'snapshots.csv', data: csv },
        { name: 'photos/broken.jpg', data: 'not an image at all' },
        { name: photoPathForDate('2025-01-05'), data: await fixtureJpeg(64, 48) },
      ]);

      const body = (await postPreview(t, account, zip, { filename: 'x.zip', contentType: 'application/zip' }))
        .json() as { preview: ImportPreview };

      expect(body.preview.invalidRows).toEqual([
        { rowNumber: 2, issues: [{ field: 'photoFile', code: 'photo_path_unsafe' }] },
        { rowNumber: 3, issues: [{ field: 'photoFile', code: 'photo_entry_missing' }] },
        { rowNumber: 4, issues: [{ field: 'photoFile', code: 'photo_undecodable' }] },
      ]);
      expect(body.preview.counts).toMatchObject({ validRows: 1, photosPresent: 1, photosMissing: 0 });
    });
  });

  describe('confirm', () => {
    it('imports the valid rows and skips the invalid ones', async () => {
      const account = await seedAccount(t);
      const csv = buildCsv([
        snapshotRow('2025-01-02', { pullUps: 4 }),
        snapshotRow('2025-01-03', {}, { [WEIGHT]: 'heavy' }),
        snapshotRow('2025-01-04', { weightKg: '82.4', runSeconds: 270 }),
      ]);

      const outcome = await importFile(t, account, csv, 'skip');
      expect(outcome.status).toBe(200);
      expect(outcome.body.result).toEqual({
        imported: 2,
        replaced: 0,
        conflictSkipped: 0,
        invalidSkipped: 1,
      });
      const rows = snapshotsOf(t, account.id);
      expect(rows.map((row) => row.snapshot_date)).toEqual(['2025-01-02', '2025-01-04']);
      expect(rows[1]).toMatchObject({ weight_kg: '82.4', run_1km_seconds: 270 });
      // Not tested stays SQL NULL, never a sentinel.
      expect(rows[0]?.weight_kg).toBeNull();
    });

    it('leaves conflicting snapshots alone under skip and replaces them in full under replace', async () => {
      const csv = buildCsv([
        snapshotRow('2025-01-10', { pullUps: 9 }),
        snapshotRow('2025-01-11', { pullUps: 1 }),
      ]);

      const skipper = await seedAccount(t);
      await seedSnapshot(t, skipper.id, { date: '2025-01-10', pullUps: 3, notesMarkdown: 'mine' });

      const skipped = await importFile(t, skipper, csv, 'skip');
      expect(skipped.preview.counts).toMatchObject({ newDates: 1, conflicts: 1 });
      expect(skipped.body.result).toMatchObject({ imported: 1, replaced: 0, conflictSkipped: 1 });
      const skippedRows = snapshotsOf(t, skipper.id);
      expect(skippedRows[0]).toMatchObject({ pull_ups: 3, notes_markdown: 'mine' });

      const replacer = await seedAccount(t);
      await seedSnapshot(t, replacer.id, { date: '2025-01-10', pullUps: 3, notesMarkdown: 'mine' });

      const replaced = await importFile(t, replacer, csv, 'replace');
      expect(replaced.body.result).toMatchObject({ imported: 1, replaced: 1, conflictSkipped: 0 });
      const replacedRows = snapshotsOf(t, replacer.id);
      // Full replacement: the imported blank overwrites the existing note.
      expect(replacedRows[0]).toMatchObject({ pull_ups: 9 });
      expect(replacedRows[0]?.notes_markdown).toBeNull();
    });

    it('removes the live photo when a replacing row carries a blank photo_file', async () => {
      const account = await seedAccount(t);
      const existing = await seedSnapshot(t, account.id, { date: '2025-01-10', photo: true });
      const photoId = existing.photo?.id ?? '';
      expect(await exists(photoPath(t.deps.config, photoId))).toBe(true);

      const outcome = await importFile(
        t,
        account,
        buildCsv([snapshotRow('2025-01-10', { pullUps: 2 })]),
        'replace',
      );

      expect(outcome.body.result).toMatchObject({ replaced: 1 });
      const rows = snapshotsOf(t, account.id);
      expect(rows[0]?.photo_id).toBeNull();
      expect(t.deps.repos.photos.findById(account.id, photoId)).toBeUndefined();
      // Commit first, unlink after: the row is gone and so are the bytes.
      expect(await exists(photoPath(t.deps.config, photoId))).toBe(false);
    });

    it('answers 409 import_staging_expired for an unknown, expired or already consumed staging', async () => {
      const account = await seedAccount(t);
      const csv = buildCsv([snapshotRow('2025-01-02')]);

      const unknown = await postConfirm(t, account, '01JJJJJJJJJJJJJJJJJJJJJJJJ', 'skip');
      expect(unknown.statusCode).toBe(409);
      expect(unknown.json().error.code).toBe('import_staging_expired');

      const staged = (await postPreview(t, account, csv)).json() as { stagingId: string };
      const first = await postConfirm(t, account, staged.stagingId, 'skip');
      expect(first.statusCode).toBe(200);
      const second = await postConfirm(t, account, staged.stagingId, 'skip');
      expect(second.statusCode).toBe(409);

      const other = (await postPreview(t, account, csv)).json() as { stagingId: string };
      t.clock.advanceMs(31 * 60 * 1000);
      const expired = await postConfirm(t, account, other.stagingId, 'skip');
      expect(expired.statusCode).toBe(409);
    });

    it('never lets another account confirm a staging', async () => {
      const owner = await seedAccount(t);
      const stranger = await seedAccount(t);
      const staged = (
        await postPreview(t, owner, buildCsv([snapshotRow('2025-01-02')]))
      ).json() as { stagingId: string };

      const response = await postConfirm(t, stranger, staged.stagingId, 'skip');
      expect(response.statusCode).toBe(409);
    });

    it('re-runs the conflict check at confirm time rather than trusting the stored preview', async () => {
      const account = await seedAccount(t);
      const csv = buildCsv([snapshotRow('2025-01-05', { pullUps: 1 }), snapshotRow('2025-01-06')]);

      const staged = (await postPreview(t, account, csv)).json() as {
        stagingId: string;
        preview: ImportPreview;
      };
      expect(staged.preview.counts).toMatchObject({ newDates: 2, conflicts: 0 });

      // The journal gains a snapshot on an imported date AFTER the preview was taken.
      await seedSnapshot(t, account.id, { date: '2025-01-05', pullUps: 8 });

      const response = await postConfirm(t, account, staged.stagingId, 'skip');
      expect(response.statusCode).toBe(200);
      expect((response.json() as { result: ImportResult }).result).toEqual({
        imported: 1,
        replaced: 0,
        conflictSkipped: 1,
        invalidSkipped: 0,
      });
      expect(snapshotsOf(t, account.id)[0]).toMatchObject({ pull_ups: 8 });
    });

    it('leaves the journal completely untouched when the transaction fails', async () => {
      const account = await seedAccount(t);
      const existing = await seedSnapshot(t, account.id, { date: '2025-02-20', pullUps: 3 });

      const csv = buildCsv([
        snapshotRow('2025-02-02', {}, { [PHOTO_FILE]: photoPathForDate('2025-02-02') }),
        snapshotRow('2025-02-03'),
      ]);
      const zip = await fixtureZip([
        { name: 'snapshots.csv', data: csv },
        { name: photoPathForDate('2025-02-02'), data: await fixtureJpeg(80, 60) },
      ]);

      const staged = (await postPreview(t, account, zip, { filename: 'x.zip', contentType: 'application/zip' }))
        .json() as { stagingId: string };

      const storedBefore = (await listStoredPhotos(t.deps.config)).map((file) => file.photoId);
      const create = t.deps.repos.snapshots.create;
      t.deps.repos.snapshots.create = () => {
        throw new Error('injected failure');
      };
      let response;
      try {
        response = await postConfirm(t, account, staged.stagingId, 'replace');
      } finally {
        t.deps.repos.snapshots.create = create;
      }

      expect(response.statusCode).toBe(500);
      const rows = snapshotsOf(t, account.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: existing.id, pull_ups: 3 });
      // The image written before the transaction has no row and its file is taken back.
      expect(t.deps.repos.photos.listIdsByAccount(account.id)).toEqual([]);
      expect((await listStoredPhotos(t.deps.config)).map((file) => file.photoId)).toEqual(storedBefore);
    });
  });

  describe('notes with newlines', () => {
    /**
     * A note containing a blank line is an ordinary Markdown paragraph break, and it was the one
     * shape that broke the round trip: csv-stringify quotes a field only when it contains the
     * delimiter, the quote character or the record delimiter, so with `\r\n` as the record
     * delimiter a bare `\n` was written unquoted. Re-importing then read one snapshot as two
     * records — an extra invalid row, a lost note, and a photo counted as missing.
     */
    const SHAPES: [string, string][] = [
      ['a Markdown paragraph break', '# Day one\n\nBaseline. *Feeling fine.*'],
      ['CRLF line endings', 'first line\r\nsecond line'],
      ['a lone carriage return', 'first line\rsecond line'],
      ['a comma', 'squats, heavy'],
      ['a double quote', 'felt "strong" today'],
      ['a trailing newline', 'done for today\n'],
      ['a leading newline', '\nstarted late'],
      ['only newlines', '\n\n'],
    ];

    it.each(SHAPES)('survives export and re-import: %s', async (_label, notes) => {
      const t = await createTestApp();
      try {
        const owner = await seedAccount(t, { verified: true });
        await seedSnapshot(t, owner.id, {
          date: '2026-08-24',
          photo: true,
          notesMarkdown: notes,
        });
        await seedSnapshot(t, owner.id, { date: '2026-10-13', photo: true });

        const exported = await t.app.inject({
          method: 'GET',
          url: '/api/export',
          headers: signedInHeaders(owner),
        });
        expect(exported.statusCode).toBe(200);

        const other = await seedAccount(t, {
          verified: true,
          username: 'receiver',
          email: 'receiver@example.test',
        });
        const preview = await postPreview(t, other, exported.rawPayload, {
          filename: 'ravifi-export.zip',
          contentType: 'application/zip',
        });
        expect(preview.statusCode).toBe(200);
        const body = preview.json() as { stagingId: string; preview: ImportPreview };

        // The whole point: two snapshots in, two snapshot rows out, none invalid, both photos seen.
        expect(body.preview.counts.totalRows).toBe(2);
        expect(body.preview.counts.validRows).toBe(2);
        expect(body.preview.counts.invalidRows).toBe(0);
        expect(body.preview.counts.photosPresent).toBe(2);
        expect(body.preview.counts.photosMissing).toBe(0);

        const confirmed = await postConfirm(t, other, body.stagingId, 'skip');
        expect(confirmed.statusCode).toBe(200);

        const restored = await t.app.inject({
          method: 'GET',
          url: '/api/snapshots',
          headers: signedInHeaders(other),
        });
        const { snapshots } = restored.json() as { snapshots: SnapshotDto[] };
        expect(snapshots).toHaveLength(2);
        const restoredNote = snapshots.find((s) => s.date === '2026-08-24');
        // The Markdown SOURCE round-trips byte for byte; that is what the editor reopens.
        expect(restoredNote?.notesMarkdown).toBe(notes);
        expect(restoredNote?.photo).not.toBeNull();
      } finally {
        await t.cleanup();
      }
    });
  });

  describe('round trip', () => {
    it('restores an exported archive into a fresh account byte for byte', async () => {
      const source = await seedAccount(t, { username: 'origin' });
      await seedSnapshot(t, source.id, {
        date: '2025-01-02',
        photo: true,
        weightKg: '82.4',
        pullUps: 0,
        pushUps: 45,
        runSeconds: 270,
        notesMarkdown: 'Day one, "hard".\n\n- rowed\n- ate',
      });
      await seedSnapshot(t, source.id, { date: '2025-01-09', pistolSquatsLeft: 3 });
      await seedSnapshot(t, source.id, { date: '2025-01-16', photo: true });

      const exported = await t.app.inject({
        method: 'GET',
        url: '/api/export',
        headers: signedInHeaders(source),
      });
      expect(exported.statusCode).toBe(200);

      const target = await seedAccount(t, { username: 'restored' });
      const outcome = await importFile(t, target, exported.rawPayload, 'skip', {
        filename: 'ravifi.zip',
        contentType: 'application/zip',
      });
      expect(outcome.status).toBe(200);
      expect(outcome.body.result).toMatchObject({ imported: 3, invalidSkipped: 0 });

      // Ids and photo urls are per-account; everything the format carries must be identical.
      const strip = (snapshot: Record<string, unknown>): Record<string, unknown> => {
        const { id: _id, account_id: _accountId, photo_id: photoId, created_at: _createdAt,
          updated_at: _updatedAt, ...rest } = snapshot;
        return { ...rest, hasPhoto: photoId !== null };
      };
      const sourceRows = snapshotsOf(t, source.id).map(strip);
      const targetRows = snapshotsOf(t, target.id).map(strip);
      expect(targetRows).toEqual(sourceRows);

      // The photo bytes survive the round trip: export copies stored bytes, and the importer's
      // re-processing of an already canonical JPEG is a fixed point.
      const sourcePhotos = t.deps.repos.photos.listIdsByAccount(source.id);
      const targetPhotos = t.deps.repos.photos.listIdsByAccount(target.id);
      expect(targetPhotos).toHaveLength(sourcePhotos.length);
      for (let index = 0; index < sourcePhotos.length; index += 1) {
        const original = await readFile(photoPath(t.deps.config, sourcePhotos[index] ?? ''));
        const restored = await readFile(photoPath(t.deps.config, targetPhotos[index] ?? ''));
        expect(restored.equals(original)).toBe(true);
      }

      // Exporting the restored account reproduces the same archive contents.
      const reexported = await t.app.inject({
        method: 'GET',
        url: '/api/export',
        headers: signedInHeaders(target),
      });
      const first = await readZip(exported.rawPayload);
      const second = await readZip(reexported.rawPayload);
      expect([...second.keys()].sort()).toEqual([...first.keys()].sort());
      for (const [name, bytes] of first) expect(second.get(name)?.equals(bytes)).toBe(true);
    });
  });
});
