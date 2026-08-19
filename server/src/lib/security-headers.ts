/**
 * Response header policy (`architecture/10-security-and-privacy.md` § Response headers and
 * `architecture/05-server-runtime.md` § SPA and static serving).
 *
 * Headers are set by the Node process, not the proxy, because they vary by path and the shell
 * HTML is identical for every client route.
 */

import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Config } from '../types.js';

/** No inline script or style is permitted; the Vite build must emit external assets only. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

export const PERMISSIONS_POLICY = 'camera=(self), geolocation=(), microphone=()';
export const HSTS = 'max-age=31536000; includeSubDomains';
export const ROBOTS_TAG = 'noindex, nofollow';

/** The public-profile prefix; shell responses under it carry `X-Robots-Tag` (`functional/06`). */
export const PUBLIC_PROFILE_PREFIX = '/u/';

/** `/api` and everything under it; the SPA plugin owns every other path. */
export function isApiPath(url: string): boolean {
  return url === '/api' || url.startsWith('/api/');
}

/** Path without query string; `request.url` carries the query. */
export function pathOf(url: string): string {
  const queryIndex = url.indexOf('?');
  return queryIndex === -1 ? url : url.slice(0, queryIndex);
}

export function isPublicProfilePath(url: string): boolean {
  const path = pathOf(url);
  return path === '/u' || path.startsWith(PUBLIC_PROFILE_PREFIX);
}

/**
 * Headers applied to every response, API and shell alike. HSTS is production-only so a local
 * HTTP origin is not pinned to HTTPS in a developer's browser.
 */
export function applyBaseHeaders(reply: FastifyReply, config: Config): void {
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Referrer-Policy', 'no-referrer');
  reply.header('Cross-Origin-Opener-Policy', 'same-origin');
  reply.header('Permissions-Policy', PERMISSIONS_POLICY);
  if (config.env === 'production') reply.header('Strict-Transport-Security', HSTS);
}

/**
 * The SPA shell header set. Exported for `spa/index.ts`, which is the only other module allowed to
 * emit a CSP.
 */
export function applyShellHeaders(reply: FastifyReply, config: Config, url: string): void {
  applyBaseHeaders(reply, config);
  reply.header('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  reply.header('Cache-Control', 'no-cache');
  if (isPublicProfilePath(url)) reply.header('X-Robots-Tag', ROBOTS_TAG);
}

/**
 * Install the header policy on the root instance. `/api` responses are `no-store` and
 * `noindex, nofollow` without exception — including error envelopes, which is why this is an
 * `onRequest` hook rather than something each route remembers to do.
 */
export function applySecurityHeaders(app: FastifyInstance, config: Config): void {
  app.addHook('onRequest', async (request, reply) => {
    applyBaseHeaders(reply, config);
    if (isApiPath(request.url)) {
      reply.header('Cache-Control', 'no-store');
      reply.header('X-Robots-Tag', ROBOTS_TAG);
    }
  });
}
