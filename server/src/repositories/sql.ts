/**
 * The small amount of plumbing every repository module shares
 * (`architecture/05-server-runtime.md` § Layering rules).
 *
 * Statements are prepared once and memoised by their SQL text. Preparation is lazy rather than
 * eager at construction time because `createRepositories` is part of the dependency container and
 * the container must be constructible before a schema exists (`migrate.ts`, the operator CLI).
 */

import type Database from 'better-sqlite3';

/** Everything SQLite can bind. Booleans and `undefined` are deliberately absent: see below. */
export type SqlValue = string | number | bigint | Buffer | null;

export type Prepared<Result> = Database.Statement<SqlValue[], Result>;

export type PrepareFn = <Result>(sql: string) => Prepared<Result>;

export function createPrepare(db: Database.Database): PrepareFn {
  const cache = new Map<string, Prepared<unknown>>();
  return function prepare<Result>(sql: string): Prepared<Result> {
    const cached = cache.get(sql);
    if (cached) return cached as Prepared<Result>;
    const statement = db.prepare<SqlValue[], Result>(sql);
    cache.set(sql, statement as Prepared<unknown>);
    return statement;
  };
}

/** Booleans are `INTEGER` 0/1 in SQL and real booleans in DTOs (`architecture/02` § Encodings). */
export function toSqlBoolean(value: boolean): number {
  return value ? 1 : 0;
}

export function fromSqlBoolean(value: number): boolean {
  return value === 1;
}

/**
 * A patch field that is absent must leave the column untouched, which the `UPDATE` statements
 * express as `COALESCE(?, column)`. `null` therefore has to mean "not supplied" for those columns;
 * columns that are genuinely nullable use an explicit "provided" flag instead.
 */
export function optional<T extends SqlValue>(value: T | undefined): T | null {
  return value === undefined ? null : value;
}

export function optionalBoolean(value: boolean | undefined): number | null {
  return value === undefined ? null : toSqlBoolean(value);
}

/**
 * A row that was just written and read back in the same statement pair cannot be missing; if it
 * is, the database is not what this process thinks it is, which is a defect rather than a domain
 * failure (`architecture/05` § Layering rules: repositories never throw `DomainError`).
 */
export function requireRow<T>(row: T | undefined, what: string): T {
  if (row === undefined) throw new Error(`${what} disappeared between write and read-back`);
  return row;
}

/** `?, ?, ?` for an `IN` list; each distinct length yields its own cached statement. */
export function placeholders(count: number): string {
  return new Array<string>(count).fill('?').join(', ');
}
