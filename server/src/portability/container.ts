/**
 * Validation stage 1 — the container (`architecture/08-import-export-pipeline.md`
 * § Validation stages).
 *
 * The staged upload is a file on disk, never a buffer: the payload may be half a gigabyte and is
 * streamed into `tmp/uploads/<stagingId>` by the service. This module decides what that file *is*
 * and hands the later stages a uniform view of it — a CSV byte stream plus, for a ZIP, random
 * access to the referenced photo entries.
 *
 * The kind is sniffed from the magic bytes. The client's declared content type is not trusted:
 * a browser will happily send `application/octet-stream` for a `.zip` picked from a file manager,
 * and a hostile client controls the header outright.
 */

import { createReadStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import yauzl from 'yauzl';

/** What the payload turned out to be. Mirrors `import_stagings.kind`. */
export type ImportKind = 'csv' | 'zip';

/** The archive member the importer reads its rows from, at the archive root. */
export const SNAPSHOTS_CSV_ENTRY = 'snapshots.csv';

/**
 * ZIP local-file (`PK\x03\x04`), end-of-central-directory (`PK\x05\x06`, an empty archive) and
 * spanned-archive (`PK\x07\x08`) signatures.
 */
const ZIP_SIGNATURES: readonly number[] = [0x0304, 0x0506, 0x0708];
const SNIFF_BYTES = 4;

/** File-level reasons this stage can produce; they travel in `import_file_invalid.details`. */
export type ContainerFailureReason =
  | 'file_empty'
  | 'file_unreadable'
  | 'zip_unreadable'
  | 'zip_missing_snapshots_csv';

/**
 * The uniform view later stages program against. `openCsv` may be called more than once — the
 * confirm phase re-runs every stage against the same stored upload.
 */
export interface ImportContainer {
  kind: ImportKind;
  openCsv(): Promise<Readable>;
  hasEntry(name: string): boolean;
  readEntry(name: string): Promise<Buffer>;
  close(): Promise<void>;
}

export type ContainerResult =
  | { ok: true; container: ImportContainer }
  | { ok: false; reason: ContainerFailureReason };

/** `PK` plus a known signature word in the first four bytes means ZIP; anything else is text. */
export function sniffKind(head: Buffer): ImportKind {
  if (head.length < SNIFF_BYTES) return 'csv';
  if (head[0] !== 0x50 || head[1] !== 0x4b) return 'csv';
  const signature = head.readUInt16BE(2);
  return ZIP_SIGNATURES.includes(signature) ? 'zip' : 'csv';
}

async function readHead(path: string): Promise<Buffer> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(SNIFF_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, SNIFF_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * `lazyEntries` + `autoClose: false` because the entries are walked once to build the directory
 * index and then read out of order, one per referenced photo, long after the walk finished.
 *
 * yauzl's own `decodeStrings` validation rejects an entry whose stored name is absolute, contains
 * a `..` segment or uses backslashes, so a hostile archive never reaches the row stages at all.
 * Stage 7 still checks every CSV *reference*, which is where a traversal attempt actually lands.
 */
function openZipFile(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (error, zipfile) => {
      if (error || !zipfile) {
        reject(error ?? new Error('zip could not be opened'));
        return;
      }
      resolve(zipfile);
    });
  });
}

function readDirectory(zipfile: yauzl.ZipFile): Promise<Map<string, yauzl.Entry>> {
  return new Promise((resolve, reject) => {
    const entries = new Map<string, yauzl.Entry>();
    zipfile.on('entry', (entry: yauzl.Entry) => {
      // A directory entry carries no bytes; only files can be photo payloads.
      if (!entry.fileName.endsWith('/')) entries.set(normalizeEntryName(entry.fileName), entry);
      zipfile.readEntry();
    });
    zipfile.on('end', () => resolve(entries));
    zipfile.on('error', reject);
    zipfile.readEntry();
  });
}

/** `./photos/x.jpg` and `photos/x.jpg` name the same member; the index stores one spelling. */
export function normalizeEntryName(name: string): string {
  let normalized = name;
  while (normalized.startsWith('./')) normalized = normalized.slice(2);
  return normalized;
}

function openEntryStream(zipfile: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zipfile.openReadStream(entry, (error, stream) => {
      if (error || !stream) {
        reject(error ?? new Error('zip entry could not be read'));
        return;
      }
      resolve(stream);
    });
  });
}

async function collect(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function csvContainer(path: string): ImportContainer {
  return {
    kind: 'csv',
    openCsv: async () => createReadStream(path),
    hasEntry: () => false,
    readEntry: (name: string) => Promise.reject(new Error(`bare CSV has no entry ${name}`)),
    close: async () => undefined,
  };
}

async function zipContainer(path: string): Promise<ContainerResult> {
  let zipfile: yauzl.ZipFile;
  let entries: Map<string, yauzl.Entry>;
  try {
    zipfile = await openZipFile(path);
    entries = await readDirectory(zipfile);
  } catch {
    return { ok: false, reason: 'zip_unreadable' };
  }

  const csvEntry = entries.get(SNAPSHOTS_CSV_ENTRY);
  if (!csvEntry) {
    zipfile.close();
    return { ok: false, reason: 'zip_missing_snapshots_csv' };
  }

  return {
    ok: true,
    container: {
      kind: 'zip',
      openCsv: () => openEntryStream(zipfile, csvEntry),
      hasEntry: (name) => entries.has(normalizeEntryName(name)),
      async readEntry(name) {
        const entry = entries.get(normalizeEntryName(name));
        if (!entry) throw new Error(`no such archive entry: ${name}`);
        return collect(await openEntryStream(zipfile, entry));
      },
      close: async () => {
        zipfile.close();
      },
    },
  };
}

/**
 * Stage 1. Sniffs the staged upload and returns the container, or the file-level reason the
 * pipeline stops here.
 */
export async function openContainer(uploadPath: string): Promise<ContainerResult> {
  let size: number;
  try {
    size = (await stat(uploadPath)).size;
  } catch {
    return { ok: false, reason: 'file_unreadable' };
  }
  if (size === 0) return { ok: false, reason: 'file_empty' };

  let head: Buffer;
  try {
    head = await readHead(uploadPath);
  } catch {
    return { ok: false, reason: 'file_unreadable' };
  }

  return sniffKind(head) === 'zip'
    ? zipContainer(uploadPath)
    : { ok: true, container: csvContainer(uploadPath) };
}
