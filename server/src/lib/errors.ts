/**
 * The server's error vocabulary and its single translation into the wire envelope of
 * `architecture/04-api-contract.md` § Error envelope.
 *
 * Services throw `DomainError`; routes never build an envelope by hand — the app-level error
 * handler does it once, so the code/status mapping cannot drift between endpoints.
 */

import { ERROR_STATUS, type ApiErrorBody, type ApiErrorCode } from '@ravifi/shared';

export interface DomainErrorOptions {
  message?: string;
  /** Field name -> stable issue code, keyed by the shared validator's field names. */
  fields?: Record<string, string>;
  /** Extra payload a conflict code carries, e.g. `blockingDates`. */
  details?: Record<string, unknown>;
}

/** Human sentences for the stable codes. A caller may override any of them via `options.message`. */
const DEFAULT_MESSAGES: Record<ApiErrorCode, string> = {
  validation_failed: 'Some of the submitted values are not valid.',
  unauthenticated: 'You need to sign in to do that.',
  email_unverified: 'Verify your email address to continue.',
  forbidden: 'That request is not allowed.',
  not_found: 'That item does not exist.',
  username_taken: 'That username is already taken.',
  email_taken: 'That email address is already registered.',
  invalid_credentials: 'That email and password combination is not correct.',
  invalid_token: 'That link is invalid or has expired.',
  snapshot_date_conflict: 'A snapshot already exists for that date.',
  project_range_conflict: 'Existing snapshots fall outside the proposed project range.',
  photo_required: 'This snapshot needs a photo before it can be saved.',
  photo_unprocessable: 'That image could not be processed.',
  import_file_invalid: 'That file is not a valid Ravifi export.',
  import_range_conflict: 'The imported data conflicts with existing snapshot dates.',
  import_staging_expired: 'The import preview expired. Upload the file again.',
  no_active_project: 'This account has no active project yet.',
  payload_too_large: 'That upload is larger than the allowed size.',
  rate_limited: 'Too many requests. Try again shortly.',
  internal_error: 'Something went wrong on our side.',
};

/**
 * The only error type routes are expected to map. Anything else reaching the error handler is a
 * defect and becomes `internal_error`.
 */
export class DomainError extends Error {
  readonly code: ApiErrorCode;
  readonly fields?: Record<string, string>;
  readonly details?: Record<string, unknown>;

  constructor(code: ApiErrorCode, options: DomainErrorOptions = {}) {
    super(options.message ?? DEFAULT_MESSAGES[code]);
    this.name = 'DomainError';
    this.code = code;
    if (options.fields) this.fields = options.fields;
    if (options.details) this.details = options.details;
  }
}

/**
 * Raised by the media processor for a stream `sharp` cannot decode
 * (`architecture/07-photos-and-media.md` § Two processing paths). It is a `DomainError` so the
 * `422 photo_unprocessable` mapping needs no special case in the handler.
 */
export class PhotoUnprocessableError extends DomainError {
  constructor(options: Omit<DomainErrorOptions, 'fields'> = {}) {
    super('photo_unprocessable', options);
    this.name = 'PhotoUnprocessableError';
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}

/** HTTP status for a code; the mapping itself lives in `@ravifi/shared` so the client shares it. */
export function statusForCode(code: ApiErrorCode): number {
  return ERROR_STATUS[code];
}

/**
 * Build the response envelope. The request id travels in `message` for `internal_error` so a
 * support mail can reference it (`architecture/05` § Errors and logging).
 */
export function toErrorBody(error: DomainError, requestId: string): ApiErrorBody {
  const message =
    error.code === 'internal_error' ? `${error.message} (reference ${requestId})` : error.message;
  const body: ApiErrorBody = { error: { code: error.code, message } };
  if (error.fields) body.error.fields = error.fields;
  if (error.details) body.error.details = error.details;
  return body;
}
