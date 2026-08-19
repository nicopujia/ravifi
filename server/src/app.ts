/**
 * `buildApp(deps)` — the Fastify instance shared by production and every integration test
 * (`architecture/05-server-runtime.md` § Composition).
 *
 * It never reads `process.env` and never reads the wall clock: everything variable arrives in
 * `deps`, which is what lets `architecture/13` § Layer 2 substitute a fixed clock and in-memory
 * transports without a second app factory.
 */

import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import { ZodError } from 'zod';
import { issuesFromZodError } from '@ravifi/shared';
import { DomainError, statusForCode, toErrorBody } from './lib/errors.js';
import { applyAuthContext } from './lib/auth-context.js';
import { applySecurityHeaders } from './lib/security-headers.js';
import accountRoutes from './routes/account.js';
import authRoutes from './routes/auth.js';
import healthRoutes from './routes/health.js';
import photoRoutes from './routes/photos.js';
import portabilityRoutes from './routes/portability.js';
import projectRoutes from './routes/project.js';
import publicRoutes from './routes/public.js';
import pushRoutes from './routes/push.js';
import snapshotRoutes from './routes/snapshots.js';
import spaPlugin from './spa/index.js';
import type { Deps } from './types.js';

/** `all other /api` bucket of `architecture/10` § Rate limits; tighter per-route keys are set
 * by the routes that need them. */
const GLOBAL_RATE_LIMIT = { max: 600, timeWindow: 15 * 60 * 1000 };

function isApiPath(url: string): boolean {
  return url === '/api' || url.startsWith('/api/');
}

/** Fastify and plugin error codes that are really "the client sent too much". */
const TOO_LARGE_CODES = new Set([
  'FST_ERR_CTP_BODY_TOO_LARGE',
  'FST_REQ_FILE_TOO_LARGE',
  'FST_ERR_REQ_FILE_TOO_LARGE',
]);

interface CodedError extends Error {
  code?: string;
  statusCode?: number;
  validation?: unknown;
}

/** Everything that reaches the error handler is normalised to exactly one `DomainError`. */
function toDomainError(error: unknown): DomainError {
  if (error instanceof DomainError) return error;

  if (error instanceof ZodError) {
    return new DomainError('validation_failed', { fields: issuesFromZodError(error) });
  }

  const coded = error as CodedError;

  if (coded.code !== undefined && TOO_LARGE_CODES.has(coded.code)) {
    return new DomainError('payload_too_large');
  }
  if (coded.statusCode === 413) return new DomainError('payload_too_large');
  if (coded.validation !== undefined || coded.statusCode === 400 || coded.statusCode === 415) {
    return new DomainError('validation_failed', { message: 'The request body could not be read.' });
  }
  if (coded.statusCode === 404) return new DomainError('not_found');

  return new DomainError('internal_error');
}

export function buildApp(deps: Deps): FastifyInstance {
  const app = Fastify({
    // Cast to Fastify's own logger interface so the instance keeps the default generics and
    // route plugins stay assignable to plain `FastifyPluginAsync`.
    loggerInstance: deps.logger as FastifyBaseLogger,
    // nginx terminates TLS on the same host; only the loopback proxy may set X-Forwarded-For
    // (`architecture/10` § Rate limits).
    trustProxy: 'loopback',
    genReqId: () => deps.ids.ulid(),
  });

  app.register(cookie);
  app.register(multipart, {
    limits: {
      files: 1,
      fileSize: deps.config.maxImportBytes,
      fields: 16,
      fieldSize: 1_000_000,
    },
  });
  app.register(rateLimit, {
    global: true,
    max: GLOBAL_RATE_LIMIT.max,
    timeWindow: GLOBAL_RATE_LIMIT.timeWindow,
    // Static assets and the SPA shell are not rate limited; the table in `architecture/10`
    // covers `/api` only.
    allowList: (request: FastifyRequest) => !isApiPath(request.url),
    errorResponseBuilder: (request: FastifyRequest) =>
      toErrorBody(new DomainError('rate_limited'), String(request.id)),
  });

  applySecurityHeaders(app, deps.config);
  applyAuthContext(app, deps);

  app.register(healthRoutes, { prefix: '/api' });
  app.register(authRoutes, { prefix: '/api' });
  app.register(accountRoutes, { prefix: '/api' });
  app.register(projectRoutes, { prefix: '/api' });
  app.register(snapshotRoutes, { prefix: '/api' });
  app.register(photoRoutes, { prefix: '/api' });
  app.register(portabilityRoutes, { prefix: '/api' });
  app.register(pushRoutes, { prefix: '/api' });
  app.register(publicRoutes, { prefix: '/api' });

  // Registered last: it owns every path the API did not claim.
  app.register(spaPlugin);

  app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    if (!isApiPath(request.url)) {
      // Non-API paths belong to the SPA plugin; until it claims them there is no shell to serve.
      reply.status(404).type('text/plain; charset=utf-8').send('Not Found');
      return;
    }
    const error = new DomainError('not_found');
    reply.status(statusForCode(error.code)).send(toErrorBody(error, String(request.id)));
  });

  app.setErrorHandler((error, request, reply) => {
    const domain = toDomainError(error);
    const status = statusForCode(domain.code);

    if (domain.code === 'internal_error') {
      request.log.error({ err: error, reqId: request.id }, 'unhandled error');
    } else {
      request.log.debug({ code: domain.code, reqId: request.id }, 'domain error');
    }

    reply.status(status).send(toErrorBody(domain, String(request.id)));
  });

  return app;
}
