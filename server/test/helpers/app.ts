/**
 * `createTestApp` — the container of `architecture/05-server-runtime.md` § Composition built
 * against a temporary `RAVIFI_DATA_DIR`, with real migrations, a fixed clock and in-memory mail
 * and push transports (`architecture/13-testing-strategy.md` § Layer 2).
 *
 * Tests never share a database and never open a listener; every request goes through
 * `app.inject()`.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { buildApp } from '../../src/app.js';
import { testConfig } from '../../src/config.js';
import { createDeps } from '../../src/container.js';
import { openDatabase } from '../../src/db/connection.js';
import { runMigrations } from '../../src/db/migrator.js';
import { createLogger } from '../../src/lib/logger.js';
import { ensureDataDirs } from '../../src/lib/paths.js';
import { FixedClock } from './clock.js';
import { MemoryMailer } from './mail.js';
import { MemoryPush } from './push.js';
import type { Config, Deps, Logger } from '../../src/types.js';

export interface TestAppOverrides {
  /** Merged over `testConfig()`; `dataDir` is always the fresh temporary directory. */
  config?: Partial<Config>;
  /** Starting instant for the {@link FixedClock}. */
  now?: string;
  clock?: FixedClock;
  mailer?: MemoryMailer;
  push?: MemoryPush;
  logger?: Logger;
  /**
   * Extra routes registered under `/api` after `buildApp`, for tests that need a probe endpoint
   * (for example one that reports `request.account`). Not part of the production surface.
   */
  testRoutes?: FastifyPluginAsync;
}

export interface TestApp {
  app: FastifyInstance;
  deps: Deps;
  clock: FixedClock;
  mailer: MemoryMailer;
  push: MemoryPush;
  dataDir: string;
  cleanup(): Promise<void>;
}

export async function createTestApp(overrides: TestAppOverrides = {}): Promise<TestApp> {
  const dataDir = await mkdtemp(join(tmpdir(), 'ravifi-test-'));
  const config = testConfig({ ...overrides.config, dataDir });

  const clock = overrides.clock ?? new FixedClock(overrides.now);
  const mailer = overrides.mailer ?? new MemoryMailer();
  const push = overrides.push ?? new MemoryPush();
  const logger = overrides.logger ?? createLogger({ ...config, logLevel: 'silent' });

  await ensureDataDirs(config);
  const db = openDatabase(config);
  runMigrations(db, { nowIso: clock.nowIso() });

  const deps = createDeps(config, db, { clock, logger, mail: mailer, push });
  const app = buildApp(deps);
  if (overrides.testRoutes) app.register(overrides.testRoutes, { prefix: '/api' });
  await app.ready();

  return {
    app,
    deps,
    clock,
    mailer,
    push,
    dataDir,
    async cleanup() {
      await app.close();
      db.close();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}
