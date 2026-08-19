/**
 * `GET /api/health` — the liveness and release check of
 * `architecture/12-operations-and-deployment.md` § Release procedure.
 */

import type { FastifyPluginAsync } from 'fastify';
import { BUILD_ID } from '../build-info.js';
import { currentSchemaVersion } from '../db/migrator.js';

const healthRoutes: FastifyPluginAsync = async (app) => {
  const { deps } = app;
  // Read once at registration: migrations have already run and the version cannot change while
  // the process is alive, so the handler stays free of SQL.
  const schemaVersion = currentSchemaVersion(deps.db);

  app.get('/health', async () => ({
    status: 'ok' as const,
    buildId: BUILD_ID,
    schemaVersion,
    now: deps.clock.nowIso(),
  }));
};

export default healthRoutes;
