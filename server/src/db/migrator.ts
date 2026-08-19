/**
 * Forward-only migration runner (`architecture/02-data-model.md` § Migrations).
 *
 * Files are `NNN-name.sql`, append-only. Each higher-numbered file is applied inside its own
 * transaction and its version recorded, so a failure leaves the database at the last complete
 * version rather than half-way through a file. There are no down migrations.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type Database from 'better-sqlite3';

const FILE_PATTERN = /^(\d+)-[A-Za-z0-9._-]+\.sql$/;

export interface MigrationFile {
  version: number;
  name: string;
  path: string;
}

export interface MigrationResult {
  applied: number[];
  version: number;
}

/**
 * Resolved from `import.meta.url`, so the same code works from `src` under `node --watch` and from
 * `dist` in production, where `scripts/copy-assets.mjs` places the same directory.
 */
export function migrationsDir(): string {
  return fileURLToPath(new URL('./migrations/', import.meta.url));
}

export function listMigrations(dir: string = migrationsDir()): MigrationFile[] {
  return readdirSync(dir)
    .map((name) => {
      const match = FILE_PATTERN.exec(name);
      if (!match) return null;
      const digits = match[1];
      if (digits === undefined) return null;
      return { version: Number(digits), name, path: join(dir, name) } satisfies MigrationFile;
    })
    .filter((entry): entry is MigrationFile => entry !== null)
    .sort((a, b) => a.version - b.version);
}

/** The version table is created up front so a fresh database can be read before file 001 runs. */
function ensureVersionTable(db: Database.Database): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)',
  );
}

export function currentSchemaVersion(db: Database.Database): number {
  ensureVersionTable(db);
  const row = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as
    | { version: number | null }
    | undefined;
  return row?.version ?? 0;
}

export function appliedVersions(db: Database.Database): number[] {
  ensureVersionTable(db);
  const rows = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as {
    version: number;
  }[];
  return rows.map((row) => row.version);
}

export interface MigrateOptions {
  dir?: string;
  /** Instant recorded in `schema_migrations.applied_at`; injected so tests stay deterministic. */
  nowIso?: string;
  onApplied?: (file: MigrationFile) => void;
}

/**
 * Apply every migration newer than the recorded version. Idempotent: a second call on an
 * up-to-date database applies nothing and reports the same version.
 */
export function runMigrations(db: Database.Database, options: MigrateOptions = {}): MigrationResult {
  const dir = options.dir ?? migrationsDir();
  ensureVersionTable(db);
  const current = currentSchemaVersion(db);
  const pending = listMigrations(dir).filter((file) => file.version > current);
  const record = db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)');
  const applied: number[] = [];

  for (const file of pending) {
    const sql = readFileSync(file.path, 'utf8');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      record.run(file.version, options.nowIso ?? new Date().toISOString());
      db.exec('COMMIT');
    } catch (error) {
      if (db.inTransaction) db.exec('ROLLBACK');
      throw new Error(`migration ${file.name} failed: ${(error as Error).message}`, {
        cause: error,
      });
    }
    applied.push(file.version);
    options.onApplied?.(file);
  }

  return { applied, version: currentSchemaVersion(db) };
}
