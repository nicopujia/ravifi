/**
 * Push subscription endpoints (`architecture/04-api-contract.md` § Push).
 *
 * Every route is behind `requireVerified`: an unverified account cannot arrange for mail-free
 * notifications any more than it can write snapshots
 * (`architecture/10-security-and-privacy.md` § Sessions and guards).
 */

import type { FastifyPluginAsync } from 'fastify';
import {
  pushSubscriptionInputSchema,
  pushSubscriptionPatchSchema,
  type PushPublicKeyResponse,
  type PushSubscriptionResponse,
  type PushSubscriptionsResponse,
} from '@ravifi/shared';
import { createPushService } from '../services/push.js';

interface SubscriptionParams {
  subscriptionId: string;
}

const pushRoutes: FastifyPluginAsync = async (app) => {
  const service = createPushService(app.deps);

  app.get('/push/public-key', async (request, reply): Promise<PushPublicKeyResponse> => {
    await app.requireVerified(request, reply);
    return { publicKey: service.publicKey() };
  });

  app.get('/push/subscriptions', async (request, reply): Promise<PushSubscriptionsResponse> => {
    const account = await app.requireVerified(request, reply);
    return { subscriptions: service.list(account.id) };
  });

  /** Upsert keyed by the endpoint URL, which is the installation's identity. */
  app.put('/push/subscriptions', async (request, reply): Promise<PushSubscriptionResponse> => {
    const account = await app.requireVerified(request, reply);
    const input = pushSubscriptionInputSchema.parse(request.body);
    return { subscription: service.subscribe(account.id, input) };
  });

  app.patch<{ Params: SubscriptionParams }>(
    '/push/subscriptions/:subscriptionId',
    async (request, reply): Promise<PushSubscriptionResponse> => {
      const account = await app.requireVerified(request, reply);
      const patch = pushSubscriptionPatchSchema.parse(request.body);
      return {
        subscription: service.patch(account.id, request.params.subscriptionId, patch),
      };
    },
  );

  app.delete<{ Params: SubscriptionParams }>(
    '/push/subscriptions/:subscriptionId',
    async (request, reply) => {
      const account = await app.requireVerified(request, reply);
      service.remove(account.id, request.params.subscriptionId);
      return reply.status(204).send();
    },
  );
};

export default pushRoutes;
