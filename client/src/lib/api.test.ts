/**
 * The error envelope is the client's whole understanding of a refusal, so its parsing is tested
 * against constructed `Response` objects rather than a live server.
 */

import { describe, expect, it } from 'vitest';
import { API_ERROR_CODES } from '@ravifi/shared';
import {
  ApiError,
  NetworkError,
  codeForStatus,
  errorFromResponse,
  filenameFromContentDisposition,
  resolveApiPath,
} from './api';

function envelope(
  status: number,
  body: unknown,
  init: ResponseInit = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

describe('errorFromResponse', () => {
  it('reads code, message, fields and details from the documented envelope', async () => {
    const error = await errorFromResponse(
      envelope(400, {
        error: {
          code: 'validation_failed',
          message: 'Some of the submitted values are not valid.',
          fields: { weightKg: 'weight_not_positive' },
          details: { requestId: 'abc' },
        },
      }),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe('validation_failed');
    expect(error.message).toBe('Some of the submitted values are not valid.');
    expect(error.fields).toEqual({ weightKg: 'weight_not_positive' });
    expect(error.details).toEqual({ requestId: 'abc' });
  });

  it('keeps the conflict details a view needs to explain itself', async () => {
    const error = await errorFromResponse(
      envelope(409, {
        error: {
          code: 'snapshot_date_conflict',
          message: 'A snapshot already exists for that date.',
          details: { snapshotId: 's-1', date: '2026-09-12' },
        },
      }),
    );

    expect(error.code).toBe('snapshot_date_conflict');
    expect(error.details).toEqual({ snapshotId: 's-1', date: '2026-09-12' });
  });

  it('accepts every documented code verbatim', async () => {
    for (const code of API_ERROR_CODES) {
      const error = await errorFromResponse(envelope(400, { error: { code, message: 'x' } }));
      expect(error.code).toBe(code);
    }
  });

  it('falls back to a status-derived code for a body that is not the envelope', async () => {
    const html = new Response('<html>502</html>', {
      status: 502,
      headers: { 'content-type': 'text/html' },
    });
    const error = await errorFromResponse(html);

    expect(error.code).toBe('internal_error');
    expect(error.status).toBe(502);
    expect(error.message).toContain('502');
  });

  it('ignores an unknown code rather than trusting it', async () => {
    const error = await errorFromResponse(
      envelope(404, { error: { code: 'teapot', message: 'nope' } }),
    );
    expect(error.code).toBe('not_found');
    expect(error.message).toBe('nope');
  });

  it('drops non-string field issue values', async () => {
    const error = await errorFromResponse(
      envelope(400, {
        error: { code: 'validation_failed', message: 'x', fields: { weightKg: 12, date: 'date_invalid_format' } },
      }),
    );
    expect(error.fields).toEqual({ date: 'date_invalid_format' });
  });

  it('survives an empty body', async () => {
    const error = await errorFromResponse(new Response(null, { status: 401 }));
    expect(error.code).toBe('unauthenticated');
    expect(error.fields).toBeUndefined();
    expect(error.details).toBeUndefined();
  });
});

describe('codeForStatus', () => {
  it('maps the statuses the contract fixes', () => {
    expect(codeForStatus(400)).toBe('validation_failed');
    expect(codeForStatus(401)).toBe('unauthenticated');
    expect(codeForStatus(403)).toBe('forbidden');
    expect(codeForStatus(404)).toBe('not_found');
    expect(codeForStatus(413)).toBe('payload_too_large');
    expect(codeForStatus(429)).toBe('rate_limited');
    expect(codeForStatus(500)).toBe('internal_error');
  });
});

describe('the two error types', () => {
  it('are distinguishable, because the UI renders them differently', () => {
    const network = new NetworkError();
    const api = new ApiError({ status: 409, code: 'photo_required', message: 'x' });

    expect(network).toBeInstanceOf(NetworkError);
    expect(network).not.toBeInstanceOf(ApiError);
    expect(api).toBeInstanceOf(ApiError);
    expect(api).not.toBeInstanceOf(NetworkError);
    expect(network.name).toBe('NetworkError');
    expect(api.name).toBe('ApiError');
  });
});

describe('resolveApiPath', () => {
  it('accepts both the prefixed and unprefixed forms', () => {
    expect(resolveApiPath('/session')).toBe('/api/session');
    expect(resolveApiPath('/api/session')).toBe('/api/session');
    expect(resolveApiPath('session')).toBe('/api/session');
  });

  it('refuses a cross-origin URL', () => {
    expect(() => resolveApiPath('https://example.com/api/session')).toThrow();
    expect(() => resolveApiPath('//example.com/api/session')).toThrow();
  });
});

describe('filenameFromContentDisposition', () => {
  it('reads the quoted filename the export sends', () => {
    expect(
      filenameFromContentDisposition('attachment; filename="ravifi-nico-2026-08-19.zip"'),
    ).toBe('ravifi-nico-2026-08-19.zip');
  });

  it('prefers the RFC 5987 form when both are present', () => {
    expect(
      filenameFromContentDisposition("attachment; filename=\"plain.zip\"; filename*=UTF-8''caf%C3%A9.zip"),
    ).toBe('café.zip');
  });

  it('returns null when there is nothing usable', () => {
    expect(filenameFromContentDisposition(null)).toBeNull();
    expect(filenameFromContentDisposition('attachment')).toBeNull();
  });
});
