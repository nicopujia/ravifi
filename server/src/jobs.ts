/**
 * Background jobs (`architecture/05-server-runtime.md` § Background jobs).
 *
 * Single-process ownership is what makes these safe without a lock table
 * (`architecture/00-overview.md`); the only coordination needed is an in-process mutex so a slow
 * tick never overlaps its successor.
 */

import { readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { photoPath, photosRoot } from './lib/paths.js';
import type { Deps, Logger } from './types.js';

export const REMINDER_DISPATCH_INTERVAL_MS = 60_000;
export const EXPIRED_CLEANUP_INTERVAL_MS = 60 * 60_000;
export const PHOTO_GC_INTERVAL_MS = 60 * 60_000;

/** A photo file or row younger than this may still belong to an in-flight write. */
export const PHOTO_GRACE_MS = 60 * 60_000;

export type JobBody = () => Promise<void> | void;

export interface JobRunner {
  register(name: string, intervalMs: number, fn: JobBody): void;
  start(): void;
  stop(): void;
  /** Run one registered job immediately, honouring its mutex. Used by tests and by `admin`. */
  runOnce(name: string): Promise<void>;
  names(): string[];
}

interface Job {
  name: string;
  intervalMs: number;
  fn: JobBody;
  running: boolean;
  timer: NodeJS.Timeout | null;
}

export function createJobRunner(deps: Deps): JobRunner {
  const logger: Logger = deps.logger;
  const jobs = new Map<string, Job>();
  let started = false;

  async function tick(job: Job): Promise<void> {
    if (job.running) {
      logger.warn({ job: job.name }, 'job still running; skipping tick');
      return;
    }
    job.running = true;
    const startedAt = Date.now();
    try {
      await job.fn();
      logger.debug({ job: job.name, durationMs: Date.now() - startedAt }, 'job finished');
    } catch (error) {
      logger.error({ job: job.name, err: error }, 'job failed');
    } finally {
      job.running = false;
    }
  }

  return {
    register(name, intervalMs, fn) {
      if (jobs.has(name)) throw new Error(`job already registered: ${name}`);
      jobs.set(name, { name, intervalMs, fn, running: false, timer: null });
    },
    start() {
      if (started) return;
      started = true;
      for (const job of jobs.values()) {
        job.timer = setInterval(() => void tick(job), job.intervalMs);
        // Timers must not hold the process open during a graceful shutdown.
        job.timer.unref();
      }
    },
    stop() {
      started = false;
      for (const job of jobs.values()) {
        if (job.timer) clearInterval(job.timer);
        job.timer = null;
      }
    },
    async runOnce(name) {
      const job = jobs.get(name);
      if (!job) throw new Error(`unknown job: ${name}`);
      await tick(job);
    },
    names() {
      return [...jobs.keys()];
    },
  };
}

/* ------------------------------------------------------------------ *
 * expired-cleanup
 * ------------------------------------------------------------------ */

/**
 * Delete expired sessions, consumed or expired `account_tokens`, and expired `import_stagings`
 * together with their staged upload files. Rows go first; files afterwards, per
 * `architecture/02` § Deletion mechanics.
 */
export async function expiredCleanup(deps: Deps): Promise<void> {
  const nowIso = deps.clock.nowIso();
  const { sessions, tokens, importStagings } = deps.repos;

  const staleUploads = deps.withTransaction(() => {
    sessions.deleteExpired(nowIso);
    tokens.deleteExpiredOrConsumed(nowIso);

    // The paths are read before the rows go: afterwards nothing knows where the files were.
    const paths = importStagings.listExpired(nowIso).map((staging) => staging.uploadPath);
    importStagings.deleteExpired(nowIso);
    return paths;
  });

  for (const path of staleUploads) {
    await unlink(path).catch(() => undefined);
  }
}

/* ------------------------------------------------------------------ *
 * photo-gc
 * ------------------------------------------------------------------ */

/** Every `<id>.jpg` currently under `photos/`, as photo ids. */
async function listStoredPhotoIds(deps: Deps): Promise<{ id: string; path: string }[]> {
  const root = photosRoot(deps.config);
  const found: { id: string; path: string }[] = [];
  let shards: string[];
  try {
    shards = await readdir(root);
  } catch {
    return found;
  }
  for (const shard of shards) {
    let files: string[];
    try {
      files = await readdir(join(root, shard));
    } catch {
      continue;
    }
    for (const file of files) {
      if (!file.endsWith('.jpg')) continue;
      found.push({ id: file.slice(0, -'.jpg'.length), path: join(root, shard, file) });
    }
  }
  return found;
}

/**
 * Two sweeps:
 *
 * 1. `photos` rows unreferenced by any snapshot and older than the grace window are deleted, then
 *    their files unlinked (commit-then-unlink).
 * 2. Files with no `photos` row and older than the grace window are unlinked. The grace window is
 *    what keeps the sweep from racing an in-flight write, which renames the file into place
 *    *before* inserting the row (`architecture/07` § Storage).
 */
export async function photoGc(deps: Deps): Promise<void> {
  const cutoffMs = deps.clock.now().getTime() - PHOTO_GRACE_MS;
  const cutoff = new Date(cutoffMs).toISOString();
  const photos = deps.repos.photos;

  const orphanedRows = deps.withTransaction(() => {
    const rows = photos.listUnreferenced(cutoff);
    // Deletion stays account-scoped even here: the sweep found the row, the account owns it.
    for (const row of rows) photos.deleteById(row.accountId, row.id);
    return rows.map((row) => row.id);
  });

  for (const id of orphanedRows) {
    await unlink(photoPath(deps.config, id)).catch(() => undefined);
  }

  for (const stored of await listStoredPhotoIds(deps)) {
    if (photos.findOwnerAccountId(stored.id) !== undefined) continue;
    const info = await stat(stored.path).catch(() => null);
    if (info && info.mtimeMs > cutoffMs) continue;
    await unlink(stored.path).catch(() => undefined);
  }

  if (orphanedRows.length > 0) {
    deps.logger.info({ job: 'photo-gc', removedRows: orphanedRows.length }, 'photo rows collected');
  }
}

/* ------------------------------------------------------------------ *
 * reminder-dispatch
 * ------------------------------------------------------------------ */

export type ReminderDispatch = (deps: Deps) => Promise<void>;

/**
 * The dispatch loop of `architecture/09-reminders-and-push.md` § Dispatch loop lives in
 * `services/reminders.ts`, which registers itself here when it is imported. The fallback loads it
 * on first tick, so the job dispatches even in a process whose module graph never reached the
 * reminder service — the runner never silently does nothing.
 */
let reminderDispatch: ReminderDispatch | null = null;

const loadReminderDispatch: ReminderDispatch = async (deps) => {
  const { dispatchDueReminders } = await import('./services/reminders.js');
  await dispatchDueReminders(deps);
};

export function setReminderDispatch(fn: ReminderDispatch): void {
  reminderDispatch = fn;
}

export function getReminderDispatch(): ReminderDispatch {
  return reminderDispatch ?? loadReminderDispatch;
}

/** Register the three jobs of `architecture/05` § Background jobs on a runner. */
export function registerCoreJobs(runner: JobRunner, deps: Deps): void {
  runner.register('reminder-dispatch', REMINDER_DISPATCH_INTERVAL_MS, () =>
    getReminderDispatch()(deps),
  );
  runner.register('expired-cleanup', EXPIRED_CLEANUP_INTERVAL_MS, () => expiredCleanup(deps));
  runner.register('photo-gc', PHOTO_GC_INTERVAL_MS, () => photoGc(deps));
}
