/**
 * `GET /api/public/profiles/:username` — the only unauthenticated data endpoint
 * (`architecture/04-api-contract.md` § Public profile).
 *
 * The handler parses the parameter, calls one service method and returns its projection. It never
 * looks at `request.account`: a signed-in visitor sees exactly what a signed-out one sees, and the
 * visibility decision lives in `services/public-profile.ts`
 * (`architecture/05-server-runtime.md` § Layering rules).
 *
 * A malformed parameter fails the same way an unknown username does. Answering `validation_failed`
 * for, say, a reserved or over-long name would turn the URL space into an oracle, which is exactly
 * what the uniform 404 of `architecture/10-security-and-privacy.md` forbids.
 */

import { z } from 'zod';
import type { PublicProfileResponse } from '@ravifi/shared';
import { DomainError } from '../lib/errors.js';
import { createPublicProfileService } from '../services/public-profile.js';
import type { FastifyPluginAsync } from 'fastify';

const profileParams = z.object({ username: z.string().min(1) });

const publicRoutes: FastifyPluginAsync = async (app) => {
  const service = createPublicProfileService(app.deps);

  app.get('/public/profiles/:username', async (request): Promise<PublicProfileResponse> => {
    const parsed = profileParams.safeParse(request.params);
    if (!parsed.success) throw new DomainError('not_found');
    return service.byUsername(parsed.data.username);
  });
};

export default publicRoutes;
