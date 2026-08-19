/**
 * `npm run migrate` — apply pending migrations against `RAVIFI_DATA_DIR` without opening the HTTP
 * listener (`architecture/12-operations-and-deployment.md` § Release procedure, step 3).
 */

import { checkpointAndClose, openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrator.js';
import { ConfigError, loadConfig } from './config.js';
import { ensureDataDirs } from './lib/paths.js';

async function main(): Promise<void> {
  const config = loadConfig();
  await ensureDataDirs(config);
  const db = openDatabase(config);
  try {
    const result = runMigrations(db, {
      onApplied: (file) => process.stdout.write(`applied ${file.name}\n`),
    });
    process.stdout.write(
      result.applied.length === 0
        ? `schema already at version ${result.version}\n`
        : `schema now at version ${result.version}\n`,
    );
  } finally {
    checkpointAndClose(db);
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(78);
  }
  process.stderr.write(`migration failed: ${String(error)}\n`);
  process.exit(1);
});
