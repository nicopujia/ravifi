/**
 * Every filesystem path under `RAVIFI_DATA_DIR` is derived here
 * (`architecture/05-server-runtime.md` § Storage layout). No path string for a photo is ever
 * stored in the database: a photo id is enough to find its bytes.
 */

import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Config } from '../types.js';

/** The one helper every other path function is built from. */
export function dataPath(config: Config, ...segments: string[]): string {
  return join(config.dataDir, ...segments);
}

export function dbDir(config: Config): string {
  return dataPath(config, 'db');
}

export function dbPath(config: Config): string {
  return dataPath(config, 'db', 'ravifi.db');
}

export function photosRoot(config: Config): string {
  return dataPath(config, 'photos');
}

/** `xx` keeps any single directory small; ULIDs are uppercase so the shard is too. */
export function photoShard(photoId: string): string {
  return photoId.slice(0, 2);
}

export function photoDir(config: Config, photoId: string): string {
  return dataPath(config, 'photos', photoShard(photoId));
}

export function photoPath(config: Config, photoId: string): string {
  return dataPath(config, 'photos', photoShard(photoId), `${photoId}.jpg`);
}

export function tmpRoot(config: Config): string {
  return dataPath(config, 'tmp');
}

export function tmpPhotoDir(config: Config): string {
  return dataPath(config, 'tmp', 'photos');
}

/** In-flight processed image, fsynced then renamed into {@link photoPath}. */
export function tmpPhotoPath(config: Config, photoId: string): string {
  return dataPath(config, 'tmp', 'photos', `${photoId}.jpg`);
}

export function tmpUploadDir(config: Config): string {
  return dataPath(config, 'tmp', 'uploads');
}

/** Staged import payload; never read fully into memory. */
export function tmpUploadPath(config: Config, stagingId: string): string {
  return dataPath(config, 'tmp', 'uploads', stagingId);
}

/** Create the fixed directory skeleton. Idempotent; called at startup and by `npm run migrate`. */
export async function ensureDataDirs(config: Config): Promise<void> {
  await mkdir(dbDir(config), { recursive: true });
  await mkdir(photosRoot(config), { recursive: true });
  await mkdir(tmpPhotoDir(config), { recursive: true });
  await mkdir(tmpUploadDir(config), { recursive: true });
}

/** Create the shard directory for a photo id; used by the media writer before `rename`. */
export async function ensurePhotoDir(config: Config, photoId: string): Promise<void> {
  await mkdir(photoDir(config, photoId), { recursive: true });
}
