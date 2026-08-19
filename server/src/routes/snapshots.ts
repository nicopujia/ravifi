/**
 * `/api/snapshots` — the five snapshot endpoints of `architecture/04-api-contract.md` § Snapshots.
 *
 * `POST` and `PATCH` are `multipart/form-data`: a `payload` field holding the JSON snapshot input
 * and a `photo` file part, required on create and optional on save. Everything the request means
 * — the photo requirement, the date rules, the conflict, the deletion order — is decided by
 * `services/snapshot.ts`; this module only turns a multipart request into the two arguments that
 * service takes (`architecture/05-server-runtime.md` § Layering rules).
 */

import { z } from 'zod';
import {
  issuesFromZodError,
  snapshotInputSchema,
  type SnapshotInput,
  type SnapshotResponse,
  type SnapshotsResponse,
} from '@ravifi/shared';
import { DomainError } from '../lib/errors.js';
import { createSnapshotService } from '../services/snapshot.js';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';

/** `photo upload — 60 / hour / account` (`architecture/10-security-and-privacy.md` § Rate limits). */
const PHOTO_UPLOAD_LIMIT = { max: 60, timeWindow: 60 * 60 * 1000 };

const PAYLOAD_PART = 'payload';
const PHOTO_PART = 'photo';

const snapshotParams = z.object({
  snapshotId: z.string({ required_error: 'not_found' }).min(1, { message: 'not_found' }),
});

interface SnapshotBody {
  input: SnapshotInput;
  /** `undefined` when no usable `photo` part was sent; an empty part counts as no photo. */
  photo: Buffer | undefined;
}

function badMultipart(message: string, fields?: Record<string, string>): DomainError {
  return new DomainError('validation_failed', fields ? { message, fields } : { message });
}

/**
 * Read the two parts of a snapshot save.
 *
 * The file stream is buffered in full because the media processor works on a `Buffer`, and the
 * per-request `fileSize` limit is the photo limit rather than the (much larger) import limit the
 * plugin is registered with, so an oversized image is rejected as `payload_too_large` before it
 * reaches image processing.
 */
async function readSnapshotBody(request: FastifyRequest, maxPhotoBytes: number): Promise<SnapshotBody> {
  if (!request.isMultipart()) {
    throw badMultipart('This endpoint expects a multipart form with a payload part.');
  }

  let payloadText: string | undefined;
  let photo: Buffer | undefined;

  for await (const part of request.parts({ limits: { fileSize: maxPhotoBytes, files: 1 } })) {
    if (part.type === 'file') {
      // Every file part is drained, including one this endpoint ignores: an unread stream would
      // stall the iterator.
      const data = await part.toBuffer();
      if (part.file.truncated) throw new DomainError('payload_too_large');
      // A file input the user left empty arrives as a zero-byte part; that is "no photo", not a
      // photo the processor should reject (`functional/03` § Photo selection and processing).
      if (part.fieldname === PHOTO_PART && photo === undefined && data.byteLength > 0) {
        photo = data;
      }
      continue;
    }
    if (part.fieldname === PAYLOAD_PART && typeof part.value === 'string') {
      payloadText = part.value;
    }
  }

  if (payloadText === undefined) {
    throw badMultipart('The request is missing its payload part.', { payload: 'payload_required' });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(payloadText);
  } catch {
    throw badMultipart('The payload part is not valid JSON.', { payload: 'payload_invalid' });
  }

  const parsed = snapshotInputSchema.safeParse(payload);
  if (!parsed.success) {
    throw new DomainError('validation_failed', { fields: issuesFromZodError(parsed.error) });
  }
  return { input: parsed.data, photo };
}

const snapshotRoutes: FastifyPluginAsync = async (app) => {
  const { deps } = app;
  const service = createSnapshotService(deps);

  /** Uploads are limited per account, falling back to the IP for a caller with no session. */
  const uploadRateLimit = {
    rateLimit: {
      ...PHOTO_UPLOAD_LIMIT,
      keyGenerator: (request: FastifyRequest) => request.account?.id ?? request.ip,
    },
  };

  function readParams(request: FastifyRequest): string {
    const parsed = snapshotParams.safeParse(request.params);
    if (!parsed.success) throw new DomainError('not_found');
    return parsed.data.snapshotId;
  }

  app.get('/snapshots', async (request, reply): Promise<SnapshotsResponse> => {
    const account = await app.requireVerified(request, reply);
    return { snapshots: service.list(account.id) };
  });

  app.get('/snapshots/:snapshotId', async (request, reply): Promise<SnapshotResponse> => {
    const account = await app.requireVerified(request, reply);
    return { snapshot: service.get(account.id, readParams(request)) };
  });

  app.post(
    '/snapshots',
    { config: uploadRateLimit },
    async (request, reply): Promise<SnapshotResponse> => {
      const account = await app.requireVerified(request, reply);
      const body = await readSnapshotBody(request, deps.config.maxPhotoBytes);
      const snapshot = await service.create(account.id, body.input, body.photo);
      reply.status(201);
      return { snapshot };
    },
  );

  app.patch(
    '/snapshots/:snapshotId',
    { config: uploadRateLimit },
    async (request, reply): Promise<SnapshotResponse> => {
      const account = await app.requireVerified(request, reply);
      const snapshotId = readParams(request);
      const body = await readSnapshotBody(request, deps.config.maxPhotoBytes);
      return { snapshot: await service.update(account.id, snapshotId, body.input, body.photo) };
    },
  );

  app.delete('/snapshots/:snapshotId', async (request, reply): Promise<void> => {
    const account = await app.requireVerified(request, reply);
    await service.remove(account.id, readParams(request));
    reply.status(204).send();
  });
};

export default snapshotRoutes;
