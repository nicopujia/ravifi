/**
 * `GET|POST|PATCH /api/project` — the active-project endpoints of
 * `architecture/04-api-contract.md` § Project.
 *
 * The handlers parse with the shared schema, resolve the account and call exactly one service
 * method. Every rule — the single-project constraint, the range check, the reminder recompute —
 * lives in `services/project.ts` (`architecture/05-server-runtime.md` § Layering rules).
 */

import { z } from 'zod';
import { issuesFromZodError, projectInputSchema, type ProjectResponse } from '@ravifi/shared';
import { DomainError } from '../lib/errors.js';
import { createProjectService, type ProjectPatchInput } from '../services/project.js';
import type { FastifyPluginAsync } from 'fastify';

/**
 * `PATCH` accepts any subset of the three fields. The values stay `unknown` on purpose: the
 * service merges the patch onto the stored project and validates the *result* with
 * `projectInputSchema`, so there is exactly one authority on what a valid project is and a
 * partial body is never judged against a schema that requires every field.
 */
const projectPatchShape = z.object({
  name: z.unknown(),
  startDate: z.unknown(),
  durationDays: z.unknown(),
});

const projectRoutes: FastifyPluginAsync = async (app) => {
  const service = createProjectService(app.deps);

  app.get('/project', async (request, reply): Promise<ProjectResponse> => {
    const account = await app.requireVerified(request, reply);
    return { project: service.get(account.id) };
  });

  app.post('/project', async (request, reply): Promise<ProjectResponse> => {
    const account = await app.requireVerified(request, reply);
    const parsed = projectInputSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new DomainError('validation_failed', { fields: issuesFromZodError(parsed.error) });
    }
    const project = service.create(account.id, parsed.data);
    reply.status(201);
    return { project };
  });

  app.patch('/project', async (request, reply): Promise<ProjectResponse> => {
    const account = await app.requireVerified(request, reply);
    const parsed = projectPatchShape.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new DomainError('validation_failed', { fields: issuesFromZodError(parsed.error) });
    }
    const patch: ProjectPatchInput = parsed.data;
    return { project: service.update(account.id, patch) };
  });
};

export default projectRoutes;
