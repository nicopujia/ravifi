/**
 * `GET /api/photos/:photoId` — the single media URL space of
 * `architecture/04-api-contract.md` § Media.
 *
 * One endpoint serves owner and public access alike, and authorization is re-evaluated on every
 * request rather than baked into a URL, which is what makes a public -> private switch effective
 * immediately (`architecture/07-photos-and-media.md` § Serving and authorization). The decision
 * itself belongs to the service; this handler only streams the bytes and sets the caching headers.
 */

import { z } from 'zod';
import { DomainError } from '../lib/errors.js';
import { ROBOTS_TAG } from '../lib/security-headers.js';
import { createPhotoAccessService } from '../services/snapshot.js';
import type { FastifyPluginAsync } from 'fastify';

/**
 * Responses are per-user and must be revalidated, so no proxy or CDN may be placed in front of
 * `/api/photos` without revisiting `architecture/07` § Serving and authorization.
 */
const PHOTO_CACHE_CONTROL = 'private, max-age=0, must-revalidate';

const photoParams = z.object({
  photoId: z.string({ required_error: 'not_found' }).min(1, { message: 'not_found' }),
});

/** The ETag is the content hash, so a replaced photo — which gets a new id — never collides. */
function etagFor(sha256: string): string {
  return `"${sha256}"`;
}

/** `If-None-Match` is a comma-separated list and each entry may carry the weak validator prefix. */
function matchesEtag(header: string | string[] | undefined, etag: string): boolean {
  if (typeof header !== 'string') return false;
  const value = header.trim();
  if (value === '') return false;
  if (value === '*') return true;
  return value
    .split(',')
    .some((candidate) => candidate.trim().replace(/^W\//, '') === etag);
}

const photoRoutes: FastifyPluginAsync = async (app) => {
  const { deps } = app;
  const access = createPhotoAccessService(deps);

  app.get('/photos/:photoId', async (request, reply) => {
    const parsed = photoParams.safeParse(request.params);
    if (!parsed.success) throw new DomainError('not_found');
    const { photoId } = parsed.data;

    // Anonymous callers are the public-profile case; the service decides whether they may look.
    const photo = access.viewable(request.account?.id ?? null, photoId);

    // A row whose bytes are gone is indistinguishable from a photo that never existed.
    if (!(await deps.media.exists(photoId))) throw new DomainError('not_found');

    const etag = etagFor(photo.sha256);
    reply
      .header('ETag', etag)
      .header('Cache-Control', PHOTO_CACHE_CONTROL)
      .header('X-Robots-Tag', ROBOTS_TAG);

    if (matchesEtag(request.headers['if-none-match'], etag)) {
      return reply.status(304).send();
    }

    return reply
      .type('image/jpeg')
      .header('Content-Length', String(photo.byteSize))
      .send(deps.media.readStream(photoId));
  });
};

export default photoRoutes;
