/**
 * Portability endpoints (`architecture/04-api-contract.md` § Portability).
 *
 * Routes parse, resolve the account and call one service method. All nine validation stages, the
 * transaction boundary and the filesystem ordering live below this file.
 */

import { importConfirmSchema } from '@ravifi/shared';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { DomainError } from '../lib/errors.js';
import { createPortabilityService, type ImportUpload } from '../services/portability.js';

/** `import preview, export` bucket of `architecture/10-security-and-privacy.md` § Rate limits. */
const PORTABILITY_RATE_LIMIT = {
  max: 10,
  timeWindow: 60 * 60 * 1000,
  // Keyed by account: an export is expensive per owner, not per address, and two owners behind
  // one NAT must not starve each other. A caller with no session yet keys by IP.
  keyGenerator: (request: FastifyRequest): string => request.account?.id ?? request.ip,
  // `@fastify/rate-limit` throws whatever this returns, so a `DomainError` is what lets the
  // app-level handler answer `429 rate_limited` rather than `500`.
  errorResponseBuilder: (): DomainError => new DomainError('rate_limited'),
};

const portabilityRoutes: FastifyPluginAsync = async (app) => {
  const service = createPortabilityService(app.deps);

  app.get('/export', { config: { rateLimit: PORTABILITY_RATE_LIMIT } }, async (request, reply) => {
    const account = await app.requireVerified(request, reply);
    const archive = await service.exportArchive(account.id);
    reply.header('Content-Type', 'application/zip');
    reply.header('Content-Disposition', `attachment; filename="${archive.filename}"`);
    return reply.send(archive.stream);
  });

  app.post(
    '/import/preview',
    { config: { rateLimit: PORTABILITY_RATE_LIMIT } },
    async (request, reply) => {
      const account = await app.requireVerified(request, reply);

      let part;
      try {
        part = await request.file();
      } catch (error) {
        if (error instanceof DomainError) throw error;
        throw new DomainError('validation_failed', {
          message: 'Send the file as a multipart form upload.',
        });
      }
      if (!part) {
        throw new DomainError('validation_failed', { message: 'The request has no file part.' });
      }

      const upload: ImportUpload = {
        stream: part.file,
        truncated: () => part.file.truncated,
      };
      return service.preview(account.id, upload);
    },
  );

  app.post('/import/confirm', async (request, reply) => {
    const account = await app.requireVerified(request, reply);
    const body = importConfirmSchema.parse(request.body);
    return { result: await service.confirm(account.id, body) };
  });
};

export default portabilityRoutes;
