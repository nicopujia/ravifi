import { describe, expect, it } from 'vitest';

import {
  API_ERROR_CODES,
  CLIENT_HEADER,
  CLIENT_HEADER_VALUE,
  CONFLICT_POLICIES,
  ERROR_STATUS,
  QUERY_KEYS,
  SESSION_COOKIE,
  type ApiErrorCode,
  type ConflictPolicy,
} from './index.js';

describe('api constants', () => {
  it('exposes both conflict policies', () => {
    const policies: readonly ConflictPolicy[] = CONFLICT_POLICIES;
    expect(policies).toEqual(['skip', 'replace']);
  });

  it('exposes the query keys used by the client cache', () => {
    expect(QUERY_KEYS.session).toEqual(['session']);
    expect(QUERY_KEYS.project).toEqual(['project']);
    expect(QUERY_KEYS.snapshots).toEqual(['snapshots']);
    expect(QUERY_KEYS.pushSubscriptions).toEqual(['pushSubscriptions']);
    expect(QUERY_KEYS.publicProfile('ravi')).toEqual(['publicProfile', 'ravi']);
  });

  it('lists every error code exactly once and maps each to a status', () => {
    expect(new Set(API_ERROR_CODES).size).toBe(API_ERROR_CODES.length);
    expect(new Set(API_ERROR_CODES)).toEqual(new Set(Object.keys(ERROR_STATUS)));
    for (const code of API_ERROR_CODES) {
      expect(ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });

  it('maps codes to the statuses fixed by the API contract', () => {
    const expected: Record<ApiErrorCode, number> = {
      validation_failed: 400,
      invalid_token: 400,
      unauthenticated: 401,
      invalid_credentials: 401,
      email_unverified: 403,
      forbidden: 403,
      not_found: 404,
      no_active_project: 404,
      username_taken: 409,
      email_taken: 409,
      snapshot_date_conflict: 409,
      project_range_conflict: 409,
      photo_required: 409,
      import_range_conflict: 409,
      import_staging_expired: 409,
      payload_too_large: 413,
      photo_unprocessable: 422,
      import_file_invalid: 422,
      rate_limited: 429,
      internal_error: 500,
    };
    expect(ERROR_STATUS).toEqual(expected);
  });

  it('exposes the transport constants', () => {
    expect(CLIENT_HEADER).toBe('x-ravifi-client');
    expect(CLIENT_HEADER_VALUE).toBe('1');
    expect(SESSION_COOKIE).toBe('ravifi_session');
  });
});
