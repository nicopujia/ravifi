/**
 * Process entry point (`architecture/05-server-runtime.md` § Composition, § Background jobs,
 * § Errors and logging).
 *
 * Order matters: configuration is validated, the data directory exists and migrations have run
 * before the listener opens, so the process either serves a correct schema or never binds a port.
 */

import { checkpointAndClose, openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrator.js';
import { buildApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { createDeps } from './container.js';
import { createJobRunner, registerCoreJobs } from './jobs.js';
import { createLogger } from './lib/logger.js';
import { ensureDataDirs } from './lib/paths.js';
import { BUILD_ID } from './build-info.js';

/** `architecture/05` § Errors and logging: in-flight requests get 10 s, then we close anyway. */
const SHUTDOWN_GRACE_MS = 10_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config);

  await ensureDataDirs(config);
  const db = openDatabase(config);
  const migration = runMigrations(db);
  if (migration.applied.length > 0) {
    logger.info({ applied: migration.applied, version: migration.version }, 'migrations applied');
  }

  const deps = createDeps(config, db, { logger });
  const app = buildApp(deps);

  const jobs = createJobRunner(deps);
  registerCoreJobs(jobs, deps);

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');

    // Stops accepting connections and drains in-flight requests; capped so a stuck request cannot
    // hold the unit past systemd's TimeoutStopSec.
    const drained = app.close();
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      drained,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, SHUTDOWN_GRACE_MS);
      }),
    ]);
    if (timer) clearTimeout(timer);

    jobs.stop();
    checkpointAndClose(db);
    logger.info('shutdown complete');
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ host: config.host, port: config.port });
  jobs.start();
  logger.info(
    { host: config.host, port: config.port, buildId: BUILD_ID, schemaVersion: migration.version },
    'ravifi listening',
  );
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(78); // EX_CONFIG
  }
  process.stderr.write(`ravifi failed to start: ${String(error)}\n`);
  process.exit(1);
});
