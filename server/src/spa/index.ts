/**
 * The SPA shell, the hashed bundles, the service worker, the manifest, the icons and `robots.txt`
 * (`architecture/05-server-runtime.md` § SPA and static serving).
 *
 * The Node process serves these, not nginx, because the response headers differ per path while
 * the shell HTML is identical for every client route: hashed assets are immutable, the shell and
 * the worker are `no-cache`, and the shell carries the CSP plus `X-Robots-Tag: noindex, nofollow`
 * when the path is under the public-profile prefix. Splitting that policy between two programs is
 * how a rule quietly stops being applied.
 *
 * Registered last in `app.ts`, so it owns every path the API did not claim. Three consequences of
 * that are deliberate:
 *
 * 1. **An unmatched `/api` GET still gets the JSON envelope.** The wildcard route would otherwise
 *    hand a browser HTML for a mistyped endpoint.
 * 2. **A file request that misses 404s.** It never falls through to the shell
 *    (`looksLikeFileRequest`), because a missing bundle answered with HTML fails in the browser
 *    far away from its cause.
 * 3. **A missing `clientDist` degrades, it does not crash.** Server-only development runs and
 *    unit tests have no built client; they get `503` on the shell while `/api` and `/robots.txt`
 *    keep working.
 */

import { join } from 'node:path';
import { isApiPath, applyShellHeaders, pathOf } from '../lib/security-headers.js';
import { DomainError } from '../lib/errors.js';
import { ROBOTS_TXT } from './robots.js';
import {
  IMMUTABLE_CACHE_CONTROL,
  NO_CACHE,
  STATIC_CACHE_CONTROL,
  looksLikeFileRequest,
  resolveWithinRoot,
  sendFile,
  sendNotFound,
  statFile,
} from './static.js';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';

/** Hashed build output; the one prefix that may be cached for a year. */
const ASSETS_PREFIX = '/assets/';

/** Stable URLs whose bytes change on every release, so they must be revalidated every time. */
const NO_CACHE_PATHS = new Set(['/sw.js', '/manifest.webmanifest']);

/** Requesting the shell by its file name must still get shell headers, not asset headers. */
const SHELL_PATHS = new Set(['/', '/index.html']);

const spaPlugin: FastifyPluginAsync = async (app) => {
  const { config } = app.deps;
  const indexPath = join(config.clientDist, 'index.html');

  /**
   * The shell. `applyShellHeaders` is the single place the CSP and the `/u/` robots header are
   * decided; the raw `request.url` is passed because that is what carries the prefix.
   */
  async function sendShell(request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> {
    applyShellHeaders(reply, config, request.url);

    const stats = await statFile(indexPath);
    if (!stats) {
      // No built client. `503` says "this deployment is incomplete", which is true, where a `404`
      // would say "this route does not exist", which is not.
      request.log.warn({ clientDist: config.clientDist }, 'client bundle missing');
      return reply
        .status(503)
        .header('Cache-Control', 'no-store')
        .type('text/plain; charset=utf-8')
        .send('The Ravifi client bundle is not available.');
    }

    return sendFile(request, reply, indexPath, stats, NO_CACHE);
  }

  /** Serve a file from the client dist, or 404. Never falls back to the shell. */
  async function sendFromDist(
    request: FastifyRequest,
    reply: FastifyReply,
    path: string,
    cacheControl: string,
  ): Promise<FastifyReply> {
    const resolved = resolveWithinRoot(config.clientDist, path);
    if (resolved === null) return sendNotFound(reply);
    const stats = await statFile(resolved);
    if (!stats) return sendNotFound(reply);
    return sendFile(request, reply, resolved, stats, cacheControl);
  }

  app.get('/robots.txt', async (_request, reply) =>
    reply
      .header('Cache-Control', NO_CACHE)
      .type('text/plain; charset=utf-8')
      .send(ROBOTS_TXT),
  );

  async function handle(request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> {
    const path = pathOf(request.url);

    // The wildcard also catches `/api` paths no route claimed; those owe the caller the error
    // envelope of `architecture/04-api-contract.md`, not HTML.
    if (isApiPath(path)) throw new DomainError('not_found');

    if (SHELL_PATHS.has(path)) return sendShell(request, reply);
    if (path.startsWith(ASSETS_PREFIX)) {
      return sendFromDist(request, reply, path, IMMUTABLE_CACHE_CONTROL);
    }
    if (NO_CACHE_PATHS.has(path)) return sendFromDist(request, reply, path, NO_CACHE);
    if (looksLikeFileRequest(path)) {
      return sendFromDist(request, reply, path, STATIC_CACHE_CONTROL);
    }

    // Every remaining path is a client route — including one the client does not know, which the
    // SPA renders as its own not-found view.
    return sendShell(request, reply);
  }

  app.get('/', handle);
  app.get('/*', handle);
};

export default spaPlugin;
