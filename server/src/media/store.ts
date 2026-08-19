/**
 * The photo file store of `architecture/07-photos-and-media.md` § Storage.
 *
 * Bytes live on the filesystem, never in SQLite, at
 * `$RAVIFI_DATA_DIR/photos/<xx>/<PHOTO_ULID>.jpg`. Every path is derived from the photo id by
 * `lib/paths.ts`; no path string for a photo is ever stored in the database.
 */

import { createReadStream } from 'node:fs';
import { mkdir, open, readdir, rename, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ensurePhotoDir,
  photoDir,
  photoPath,
  photosRoot,
  tmpPhotoDir,
  tmpPhotoPath,
} from '../lib/paths.js';
import type { Config, ProcessedImage } from '../types.js';
import { CANONICAL_EXTENSION } from './canonical.js';

function isEnoent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';
}

/** Best-effort durability barrier on a directory entry; unsupported on some filesystems. */
async function fsyncDir(path: string): Promise<void> {
  let handle;
  try {
    handle = await open(path, 'r');
    await handle.sync();
  } catch {
    // A filesystem that refuses to fsync a directory is not a reason to fail the write.
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/**
 * Write protocol: processed bytes go to `tmp/photos/<ULID>.jpg`, are fsynced, then renamed into
 * the final path. The caller may insert the `photos` row and commit only after this resolves, so
 * a crash can leave an unreferenced FILE (collected by `photo-gc`) but never a row without bytes.
 */
export async function writePhoto(
  config: Config,
  photoId: string,
  image: ProcessedImage,
): Promise<void> {
  const tmpPath = tmpPhotoPath(config, photoId);
  await mkdir(tmpPhotoDir(config), { recursive: true });

  let handle;
  try {
    handle = await open(tmpPath, 'w');
    await handle.writeFile(image.data);
    await handle.sync();
  } catch (error) {
    await handle?.close().catch(() => undefined);
    await unlink(tmpPath).catch(() => undefined);
    throw error;
  }
  await handle.close();

  try {
    await ensurePhotoDir(config, photoId);
    await rename(tmpPath, photoPath(config, photoId));
  } catch (error) {
    await unlink(tmpPath).catch(() => undefined);
    throw error;
  }

  await fsyncDir(photoDir(config, photoId));
}

export function photoReadStream(config: Config, photoId: string): NodeJS.ReadableStream {
  return createReadStream(photoPath(config, photoId));
}

export async function photoExists(config: Config, photoId: string): Promise<boolean> {
  try {
    const info = await stat(photoPath(config, photoId));
    return info.isFile();
  } catch (error) {
    if (isEnoent(error)) return false;
    throw error;
  }
}

/**
 * Remove a photo's bytes. A missing file is success: deletion is commit-then-unlink, so a retry
 * or a `photo-gc` pass that got there first must not turn into an error
 * (`architecture/02` § Deletion mechanics, step 3).
 */
export async function unlinkPhoto(config: Config, photoId: string): Promise<void> {
  try {
    await unlink(photoPath(config, photoId));
  } catch (error) {
    if (isEnoent(error)) return;
    throw error;
  }
}

/** One stored file, as the photo id its name encodes. */
export interface StoredPhotoFile {
  photoId: string;
  path: string;
}

/** Every `<xx>/<id>.jpg` currently under `photos/`. */
export async function listStoredPhotos(config: Config): Promise<StoredPhotoFile[]> {
  const root = photosRoot(config);
  const found: StoredPhotoFile[] = [];
  let shards: string[];
  try {
    shards = await readdir(root);
  } catch (error) {
    if (isEnoent(error)) return found;
    throw error;
  }
  for (const shard of shards) {
    let files: string[];
    try {
      files = await readdir(join(root, shard));
    } catch {
      continue; // Not a directory, or vanished mid-sweep.
    }
    for (const file of files) {
      if (!file.endsWith(CANONICAL_EXTENSION)) continue;
      const photoId = file.slice(0, -CANONICAL_EXTENSION.length);
      if (photoId.length === 0) continue;
      found.push({ photoId, path: join(root, shard, file) });
    }
  }
  return found;
}

export interface SweepOrphansOptions {
  /** True when a `photos` row with this id exists. The caller owns the SQL; this module has none. */
  hasPhotoRow(photoId: string): boolean;
  /**
   * Files modified at or after this instant are left alone. The grace window is what keeps the
   * sweep from racing an in-flight write, which renames the file into place *before* the row is
   * inserted (`architecture/07` § Storage).
   */
  modifiedBefore: Date;
}

/**
 * The file half of the `photo-gc` job: unlink photo FILES with no `photos` row. Row deletion and
 * its commit-then-unlink follow-up belong to the job, which owns the database.
 */
export async function sweepOrphans(config: Config, options: SweepOrphansOptions): Promise<string[]> {
  const cutoffMs = options.modifiedBefore.getTime();
  const removed: string[] = [];
  for (const stored of await listStoredPhotos(config)) {
    if (options.hasPhotoRow(stored.photoId)) continue;
    const info = await stat(stored.path).catch(() => null);
    if (info === null || info.mtimeMs >= cutoffMs) continue;
    try {
      await unlink(stored.path);
      removed.push(stored.photoId);
    } catch (error) {
      if (!isEnoent(error)) throw error;
    }
  }
  return removed;
}
