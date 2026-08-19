/**
 * The single SQLite connection owned by the single server process
 * (`architecture/02-data-model.md` § Connection settings).
 */

import Database from 'better-sqlite3';
import { dbPath } from '../lib/paths.js';
import type { Config } from '../types.js';

/**
 * Applied in this order before any query. `foreign_keys` is load-bearing: deletion cascades are
 * the mechanism behind `functional/02` § Account deletion, so it may never be turned off outside
 * a migration.
 */
export function applyPragmas(db: Database.Database): void {
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
}

export function openDatabase(config: Config): Database.Database {
  const db = new Database(dbPath(config));
  applyPragmas(db);
  return db;
}

/** In-memory connection for unit tests that need a schema but no data directory. */
export function openMemoryDatabase(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  return db;
}

/**
 * `BEGIN IMMEDIATE` … `COMMIT`, rolling back on throw. A nested call joins the open transaction
 * rather than starting a second one, which is what lets a service compose other services without
 * either of them knowing who owns the boundary (`architecture/05` § Layering rules).
 */
export function createWithTransaction(db: Database.Database): <T>(fn: () => T) => T {
  return function withTransaction<T>(fn: () => T): T {
    if (db.inTransaction) return fn();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      if (db.inTransaction) db.exec('ROLLBACK');
      throw error;
    }
  };
}

/** Truncating checkpoint before close, so a restart never inherits a large WAL. */
export function checkpointAndClose(db: Database.Database): void {
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
  }
}
