/**
 * The backup retention cycle actually prunes.
 *
 * `functional/02-accounts-projects-and-data.md` § Backups and deletion retention lets deleted data
 * survive in disaster-recovery backups only "until it ages out under the configured retention
 * cycle", and requires that cycle to be documented. `docs/data-retention.md` — rendered verbatim
 * at /docs/data-retention — publishes 14 daily / 8 weekly / 6 monthly, so a backup set that never
 * ages out makes a published statement false.
 *
 * `deploy/scripts/backup.sh` keeps database dumps as files and photo backups as per-day
 * DIRECTORIES, and the same `prune()` helper handles both. This test runs that helper — extracted
 * from the real script, never re-implemented — over both shapes.
 *
 * It lives in the server suite because that is the only vitest project with a Node environment,
 * typecheck coverage and lint coverage; there is nothing server-specific about it.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../deploy/scripts/backup.sh', import.meta.url));

let pruneSource = '';

beforeAll(() => {
  const script = readFileSync(SCRIPT, 'utf8');
  const match = /^prune\(\) \{$.*?^\}$/ms.exec(script);
  expect(match, 'prune() not found in backup.sh').not.toBeNull();
  pruneSource = match?.[0] ?? '';
});

let workspace: string | null = null;

afterEach(() => {
  if (workspace !== null) rmSync(workspace, { recursive: true, force: true });
  workspace = null;
});

/** `days` before today, UTC, as YYYY-MM-DD. */
function dayBefore(days: number): string {
  const date = new Date(Date.now() - days * 86_400_000);
  return date.toISOString().slice(0, 10);
}

/** Runs the real prune() over `dir` with `pattern` and returns what survived. */
function runPrune(dir: string, pattern: string): string[] {
  execFileSync('bash', ['-c', `set -euo pipefail\n${pruneSource}\nprune "$1" "$2"`, '--', dir, pattern], {
    stdio: 'pipe',
  });
  return readdirSync(dir).sort();
}

describe('backup retention', () => {
  it('ages out per-day photo directories, keeping the 14 most recent', () => {
    workspace = mkdtempSync(join(tmpdir(), 'ravifi-backup-'));
    const photos = join(workspace, 'photos');
    mkdirSync(photos);

    const days = Array.from({ length: 40 }, (_, index) => dayBefore(index));
    for (const day of days) {
      // A photo backup is a directory with files in it: without `ls -d` the helper lists these
      // file names instead of the directory, and prunes nothing.
      mkdirSync(join(photos, day));
      writeFileSync(join(photos, day, 'a.jpg'), 'a');
      writeFileSync(join(photos, day, 'b.jpg'), 'b');
    }

    const survivors = runPrune(photos, '*');

    // Something was actually pruned.
    expect(survivors.length).toBeLessThan(days.length);
    // The 14 most recent are always kept.
    for (const day of days.slice(0, 14)) expect(survivors, day).toContain(day);
    // An older ordinary day — neither a Sunday nor a 1st — is gone.
    const aged = days
      .slice(14)
      .find((day) => new Date(`${day}T00:00:00Z`).getUTCDay() !== 0 && !day.endsWith('-01'));
    expect(aged, 'no ordinary aged day in the fixture').toBeDefined();
    expect(survivors).not.toContain(aged);
    // Only whole day directories are ever considered: no file from inside one leaks into the set.
    expect(survivors.every((name) => /^\d{4}-\d{2}-\d{2}$/.test(name))).toBe(true);
  });

  it('still ages out the plain-file halves of the backup set', () => {
    workspace = mkdtempSync(join(tmpdir(), 'ravifi-backup-'));
    const db = join(workspace, 'db');
    mkdirSync(db);

    const days = Array.from({ length: 40 }, (_, index) => dayBefore(index));
    for (const day of days) writeFileSync(join(db, `ravifi-${day}.db.gz`), 'x');

    const survivors = runPrune(db, 'ravifi-*.db.gz');

    expect(survivors.length).toBeLessThan(days.length);
    for (const day of days.slice(0, 14)) expect(survivors).toContain(`ravifi-${day}.db.gz`);
  });
});
