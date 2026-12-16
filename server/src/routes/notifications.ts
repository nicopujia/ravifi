/**
 * `/api/notifications` — how often an account is reminded, and which devices it reaches.
 *
 * Every route needs a verified account. A device is addressed by an id that only resolves inside
 * the caller's own account, so nobody can test, change or remove somebody else's.
 */

import {
  notificationDeviceInputSchema,
  notificationsPatchSchema,
  type NotificationsResponse,
} from '@ravifi/shared';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { DomainError } from '../lib/errors.js';
import { createNotificationService } from '../services/notifications.js';

interface DeviceParams {
  deviceId: string;
}

const TEST_LIMIT = { max: 5, timeWindow: 15 * 60 * 1000 };

const notificationRoutes: FastifyPluginAsync = async (app) => {
  const notifications = createNotificationService(app.deps);

  app.get('/notifications', async (request, reply): Promise<NotificationsResponse> => {
    const account = await app.requireVerified(request, reply);
    return notifications.get(account);
  });

  app.patch('/notifications', async (request, reply): Promise<NotificationsResponse> => {
    const account = await app.requireVerified(request, reply);
    const input = notificationsPatchSchema.parse(request.body);
    return notifications.setFrequency(account, input.frequency);
  });

  /** An upsert keyed by the endpoint, so a device can report again without appearing twice. */
  app.put('/notifications/devices', async (request, reply): Promise<NotificationsResponse> => {
    const account = await app.requireVerified(request, reply);
    const input = notificationDeviceInputSchema.parse(request.body);
    return notifications.putDevice(account, input);
  });

  app.delete<{ Params: DeviceParams }>(
    '/notifications/devices/:deviceId',
    async (request, reply) => {
      const account = await app.requireVerified(request, reply);
      notifications.removeDevice(account, request.params.deviceId);
      return reply.status(204).send();
    },
  );

  /** `204` means the push service accepted it, which is as far as a server can see. */
  app.post<{ Params: DeviceParams }>(
    '/notifications/devices/:deviceId/test',
    {
      config: {
        rateLimit: {
          ...TEST_LIMIT,
          errorResponseBuilder: () => new DomainError('rate_limited'),
          keyGenerator: (request: FastifyRequest) =>
            request.account ? `account:${request.account.id}` : `ip:${request.ip}`,
        },
      },
    },
    async (request, reply) => {
      const account = await app.requireVerified(request, reply);
      await notifications.sendTest(account, request.params.deviceId);
      return reply.status(204).send();
    },
  );
};

export default notificationRoutes;
