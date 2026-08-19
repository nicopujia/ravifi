/**
 * `PATCH /api/account/*` and `POST /api/account/delete`
 * (`architecture/04-api-contract.md` § Session and accounts).
 *
 * These three endpoints need a session but not a verified address: an account that never confirmed
 * its email may still rename itself and must always be able to delete itself
 * (`functional/02-accounts-projects-and-data.md` § Account deletion).
 */

import { z } from 'zod';
import { accountDeletionSchema, usernameSchema } from '@ravifi/shared';
import type { FastifyPluginAsync } from 'fastify';
import { createAccountService } from '../services/account.js';

const usernameChangeSchema = z.object({ username: usernameSchema });

/**
 * The one body shape `shared/src/validation` has no schema for, because the browser sends a
 * toggle rather than a form field. The issue code follows the same stable-code convention.
 */
const profileVisibilitySchema = z.object({
  isPublic: z.boolean({
    required_error: 'is_public_invalid',
    invalid_type_error: 'is_public_invalid',
  }),
});

const accountRoutes: FastifyPluginAsync = async (app) => {
  const accounts = createAccountService(app.deps);

  /**
   * The row moves in place: the previous public-profile URL stops resolving and nothing redirects
   * from it (`functional/02` § Username changes). The warning about that is the client's job.
   */
  app.patch('/account/username', async (request, reply) => {
    const account = await app.requireSession(request, reply);
    const input = usernameChangeSchema.parse(request.body);
    return reply.status(200).send({ account: accounts.changeUsername(account, input.username) });
  });

  app.patch('/account/profile-visibility', async (request, reply) => {
    const account = await app.requireSession(request, reply);
    const input = profileVisibilitySchema.parse(request.body);
    return reply
      .status(200)
      .send({ account: accounts.setProfileVisibility(account, input.isPublic) });
  });

  /**
   * The destructive flow of `functional/02` § Account deletion. The service commits the row
   * deletion and unlinks the photo files; clearing the cookie is the HTTP half and happens only
   * after that resolved, so a failed deletion never signs the owner out.
   */
  app.post('/account/delete', async (request, reply) => {
    const account = await app.requireSession(request, reply);
    const input = accountDeletionSchema.parse(request.body);
    await accounts.deleteAccount(account, input);
    await app.clearSession(request, reply);
    return reply.status(204).send();
  });
};

export default accountRoutes;
