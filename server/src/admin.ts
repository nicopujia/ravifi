/**
 * `npm run admin -- <command>` — a deliberately tiny operator CLI.
 *
 * It exists because email verification gates all data storage (`functional/02` § Registration and
 * verification): if the MTA misbehaves, an operator with shell access on the host still needs a
 * way to unblock an account. It runs on the host, against `RAVIFI_DATA_DIR`, and does nothing the
 * product itself cannot do.
 */

import { unlink } from 'node:fs/promises';
import { checkpointAndClose, openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrator.js';
import { ConfigError, loadConfig } from './config.js';
import { createWithTransaction } from './db/connection.js';
import { photoPath } from './lib/paths.js';
import { normalizeEmail } from '@ravifi/shared';
import type Database from 'better-sqlite3';
import type { Config } from './types.js';

const USAGE = `ravifi admin

  verify-email <email>          mark an account's email verified without sending mail
  list-accounts                 list accounts with verification and visibility state
  delete-account <email> --yes  permanently delete an account and its data
`;

interface AccountListRow {
  id: string;
  username: string;
  email: string;
  email_verified_at: string | null;
  profile_public: number;
  created_at: string;
}

function findAccountId(db: Database.Database, email: string): string | null {
  const row = db
    .prepare('SELECT id FROM accounts WHERE email_lower = ?')
    .get(normalizeEmail(email)) as { id: string } | undefined;
  return row?.id ?? null;
}

function verifyEmail(db: Database.Database, email: string): number {
  const id = findAccountId(db, email);
  if (id === null) {
    process.stderr.write('no account with that email address\n');
    return 1;
  }
  const nowIso = new Date().toISOString();
  db.prepare('UPDATE accounts SET email_verified_at = ?, updated_at = ? WHERE id = ?').run(
    nowIso,
    nowIso,
    id,
  );
  process.stdout.write(`verified ${id}\n`);
  return 0;
}

function listAccounts(db: Database.Database): number {
  const rows = db
    .prepare(
      'SELECT id, username, email, email_verified_at, profile_public, created_at FROM accounts ORDER BY created_at',
    )
    .all() as AccountListRow[];
  if (rows.length === 0) {
    process.stdout.write('no accounts\n');
    return 0;
  }
  for (const row of rows) {
    const verified = row.email_verified_at === null ? 'unverified' : 'verified';
    const visibility = row.profile_public === 1 ? 'public' : 'private';
    process.stdout.write(
      `${row.id}  ${row.username}  ${row.email}  ${verified}  ${visibility}  ${row.created_at}\n`,
    );
  }
  return 0;
}

/**
 * The same order as the product's own deletion flow (`architecture/02` § Deletion mechanics):
 * collect photo ids, delete the row and let the cascades run, commit, then unlink the files.
 */
async function deleteAccount(
  db: Database.Database,
  config: Config,
  email: string,
  confirmed: boolean,
): Promise<number> {
  const id = findAccountId(db, email);
  if (id === null) {
    process.stderr.write('no account with that email address\n');
    return 1;
  }
  if (!confirmed) {
    process.stderr.write(`refusing to delete ${id} without --yes\n`);
    return 1;
  }

  const withTransaction = createWithTransaction(db);
  const removed = withTransaction(() => {
    const rows = db.prepare('SELECT id FROM photos WHERE account_id = ?').all(id) as {
      id: string;
    }[];
    // Staged import archives cascade with the account and nothing sweeps them afterwards, so they
    // are collected here too (`architecture/10` § Account deletion).
    const uploads = db
      .prepare('SELECT upload_path FROM import_stagings WHERE account_id = ?')
      .all(id) as { upload_path: string }[];
    db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    return { photoIds: rows.map((row) => row.id), uploadPaths: uploads.map((row) => row.upload_path) };
  });
  const photoIds = removed.photoIds;

  for (const photoId of photoIds) {
    await unlink(photoPath(config, photoId)).catch(() => undefined);
  }
  for (const uploadPath of removed.uploadPaths) {
    await unlink(uploadPath).catch(() => undefined);
  }
  process.stdout.write(`deleted ${id} (${photoIds.length} photos)\n`);
  return 0;
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === undefined || command === '--help' || command === 'help') {
    process.stdout.write(USAGE);
    process.exit(command === undefined ? 1 : 0);
  }

  const config = loadConfig();
  const db = openDatabase(config);
  // The CLI is often the first thing run on a fresh host; a missing schema would be confusing.
  runMigrations(db);

  let code = 0;
  try {
    switch (command) {
      case 'verify-email': {
        const email = args[0];
        if (email === undefined) {
          process.stderr.write(USAGE);
          code = 1;
          break;
        }
        code = verifyEmail(db, email);
        break;
      }
      case 'list-accounts':
        code = listAccounts(db);
        break;
      case 'delete-account': {
        const email = args[0];
        if (email === undefined) {
          process.stderr.write(USAGE);
          code = 1;
          break;
        }
        code = await deleteAccount(db, config, email, args.includes('--yes'));
        break;
      }
      default:
        process.stderr.write(USAGE);
        code = 1;
    }
  } finally {
    checkpointAndClose(db);
  }
  process.exit(code);
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(78);
  }
  process.stderr.write(`admin command failed: ${String(error)}\n`);
  process.exit(1);
});
