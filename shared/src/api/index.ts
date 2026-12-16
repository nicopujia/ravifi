/**
 * Shared API surface: DTO types, request/response bodies, error vocabulary and
 * client-side constants. Types and constants only — no fetch logic, no zod, no
 * server types (`architecture/03-shared-domain-core.md` § api, `architecture/04-api-contract.md`).
 */

import type { DateString } from '../calendar/index.js';
import type { ReminderFrequency } from '../notifications/index.js';

/* ------------------------------------------------------------------ *
 * Error envelope (`architecture/04-api-contract.md` § Error envelope)
 * ------------------------------------------------------------------ */

export type ApiErrorCode =
  | 'validation_failed'
  | 'unauthenticated'
  | 'email_unverified'
  | 'forbidden'
  | 'not_found'
  | 'username_taken'
  | 'email_taken'
  | 'invalid_credentials'
  | 'invalid_token'
  | 'snapshot_date_conflict'
  | 'photo_required'
  | 'photo_unprocessable'
  | 'import_file_invalid'
  | 'import_staging_expired'
  | 'payload_too_large'
  | 'rate_limited'
  | 'push_failed'
  | 'push_unavailable'
  | 'internal_error';

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string>;
    details?: Record<string, unknown>;
  };
}

export const API_ERROR_CODES: readonly ApiErrorCode[] = [
  'validation_failed',
  'unauthenticated',
  'email_unverified',
  'forbidden',
  'not_found',
  'username_taken',
  'email_taken',
  'invalid_credentials',
  'invalid_token',
  'snapshot_date_conflict',
  'photo_required',
  'photo_unprocessable',
  'import_file_invalid',
  'import_staging_expired',
  'payload_too_large',
  'rate_limited',
  'push_failed',
  'push_unavailable',
  'internal_error',
];

/**
 * Status mapping of `architecture/04-api-contract.md`: 400 validation and
 * malformed input, 401 unauthenticated/invalid credentials, 403 forbidden and
 * `email_unverified`, 404 not found, 409 all conflict codes, 413 payload too
 * large, 422 `photo_unprocessable` and `import_file_invalid`, 429 rate limited,
 * 500 internal, 502 when the push service refused a notification, 503 when this
 * server has no push keys.
 */
export const ERROR_STATUS: Record<ApiErrorCode, number> = {
  validation_failed: 400,
  invalid_token: 400,
  unauthenticated: 401,
  invalid_credentials: 401,
  email_unverified: 403,
  forbidden: 403,
  not_found: 404,
  username_taken: 409,
  email_taken: 409,
  snapshot_date_conflict: 409,
  photo_required: 409,
  import_staging_expired: 409,
  payload_too_large: 413,
  photo_unprocessable: 422,
  import_file_invalid: 422,
  rate_limited: 429,
  push_failed: 502,
  push_unavailable: 503,
  internal_error: 500,
};

/** `details` payloads the UI needs for the conflict codes that carry data. */
export interface SnapshotDateConflictDetails {
  snapshotId: string;
  date: DateString;
}

/* ------------------------------------------------------------------ *
 * Projections
 * ------------------------------------------------------------------ */

export interface AccountDto {
  id: string;
  username: string;
  email: string;
  emailVerified: boolean;
  profilePublic: boolean;
  publicProfileUrl: string;
  createdAt: string;
}

export interface PhotoDto {
  id: string;
  url: string;
  width: number;
  height: number;
}

export interface SnapshotDto {
  id: string;
  date: DateString;
  weightKg: string | null;
  pullUps: number | null;
  pushUps: number | null;
  pistolSquatsLeft: number | null;
  pistolSquatsRight: number | null;
  runSeconds: number | null;
  notesMarkdown: string | null;
  photo: PhotoDto | null;
  updatedAt: string;
}

export interface SnapshotInput {
  date: DateString;
  weightKg: string | null;
  pullUps: number | null;
  pushUps: number | null;
  pistolSquatsLeft: number | null;
  pistolSquatsRight: number | null;
  runSeconds: number | null;
  notesMarkdown: string | null;
}

export interface PublicProfileDto {
  username: string;
  snapshots: SnapshotDto[];
}

/** One browser that asked for notifications. Its push keys never leave the server. */
export interface NotificationDeviceDto {
  id: string;
  endpoint: string;
  timeZone: string;
  /** Calendar date of the next reminder in `timeZone`; `null` if the server cannot resolve it. */
  nextReminder: DateString | null;
}

/* ------------------------------------------------------------------ *
 * Import and export (`architecture/08-import-export-pipeline.md`)
 * ------------------------------------------------------------------ */

export type ConflictPolicy = 'skip' | 'replace';

export const CONFLICT_POLICIES: readonly ConflictPolicy[] = ['skip', 'replace'];

export interface ImportRowIssue {
  field?: string;
  code: string;
}

export interface ImportPreview {
  kind: 'csv' | 'zip';
  counts: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    newDates: number;
    conflicts: number;
    photosPresent: number;
    photosMissing: number;
  };
  invalidRows: { rowNumber: number; issues: ImportRowIssue[] }[];
}

export interface ImportResult {
  imported: number;
  replaced: number;
  conflictSkipped: number;
  invalidSkipped: number;
}

export interface ImportPreviewResponse {
  stagingId: string;
  expiresAt: string;
  preview: ImportPreview;
}

/* ------------------------------------------------------------------ *
 * Request and response bodies, one pair per endpoint of
 * `architecture/04-api-contract.md`. Endpoints answering `204`/`202` with an
 * empty body have a request type only.
 * ------------------------------------------------------------------ */

/** Shared envelope of every endpoint that answers with the account projection. */
export interface AccountResponse {
  account: AccountDto;
}

/** `POST /api/auth/register` -> `201`; sets the session cookie. */
export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
}
export type RegisterResponse = AccountResponse;

/** `POST /api/auth/sign-in` -> `200`. */
export interface SignInRequest {
  email: string;
  password: string;
}
export type SignInResponse = AccountResponse;

/** `GET /api/session` -> `200`; `account` is `null` for an anonymous caller. */
export interface SessionResponse {
  account: AccountDto | null;
}

/**
 * `POST /api/auth/sign-out` -> `204`. `endpoint` is this browser's push subscription, when it has
 * one, so a signed-out device stops getting the account's notifications.
 */
export interface SignOutRequest {
  endpoint?: string;
}

/** `POST /api/auth/email-verification/confirm` -> `200`. */
export interface EmailVerificationConfirmRequest {
  token: string;
}
export type EmailVerificationConfirmResponse = AccountResponse;

/** `POST /api/auth/password-reset/request` -> `202`; never reveals existence. */
export interface PasswordResetRequestRequest {
  email: string;
}

/** `POST /api/auth/password-reset/confirm` -> `200`; revokes other sessions. */
export interface PasswordResetConfirmRequest {
  token: string;
  password: string;
}

/** `PATCH /api/account/username` -> `200`. */
export interface UsernameChangeRequest {
  username: string;
}
export type UsernameChangeResponse = AccountResponse;

/** `PATCH /api/account/profile-visibility` -> `200`. */
export interface ProfileVisibilityRequest {
  isPublic: boolean;
}
export type ProfileVisibilityResponse = AccountResponse;

/** `POST /api/account/delete` -> `204`; clears the cookie. */
export interface AccountDeleteRequest {
  password: string;
  usernameConfirmation: string;
}

/** `GET /api/snapshots` — the complete list, newest first, no pagination. */
export interface SnapshotsResponse {
  snapshots: SnapshotDto[];
}

/** `GET|POST|PATCH /api/snapshots[/:snapshotId]`; the JSON `payload` part of the multipart body. */
export interface SnapshotResponse {
  snapshot: SnapshotDto;
}
export type SnapshotCreateRequest = SnapshotInput;
export type SnapshotUpdateRequest = SnapshotInput;

/**
 * `GET /api/notifications`, and the answer of every change to them except removal:
 * `PATCH /api/notifications` and `PUT /api/notifications/devices`.
 */
export interface NotificationsResponse {
  /** The VAPID key a browser subscribes with; `null` when this server has no push keys. */
  publicKey: string | null;
  frequency: ReminderFrequency;
  devices: NotificationDeviceDto[];
}

/** `PATCH /api/notifications` -> `200`. */
export interface NotificationsPatchRequest {
  frequency: ReminderFrequency;
}

/** `PUT /api/notifications/devices` -> `200`; an upsert keyed by `endpoint`. */
export interface NotificationDevicePutRequest {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  timeZone: string;
}

/** `GET /api/public/profiles/:username` -> `200` while the profile is public. */
export type PublicProfileResponse = PublicProfileDto;

/** `POST /api/import/confirm` -> `200`. Preview responses use `ImportPreviewResponse`. */
export interface ImportConfirmRequest {
  stagingId: string;
  conflictPolicy: ConflictPolicy;
}
export interface ImportConfirmResponse {
  result: ImportResult;
}

/** `GET /api/health` -> `200` (`architecture/12-operations-and-deployment.md` § Release). */
export interface HealthResponse {
  status: 'ok';
  buildId: string;
  schemaVersion: number;
}

/* ------------------------------------------------------------------ *
 * Client constants
 * ------------------------------------------------------------------ */

export const QUERY_KEYS: {
  session: readonly ['session'];
  snapshots: readonly ['snapshots'];
  notifications: readonly ['notifications'];
  publicProfile: (username: string) => readonly ['publicProfile', string];
} = {
  session: ['session'],
  snapshots: ['snapshots'],
  notifications: ['notifications'],
  publicProfile: (username: string) => ['publicProfile', username],
};

/** Mandatory on every mutating request (`architecture/10-security-and-privacy.md` § CSRF). */
export const CLIENT_HEADER = 'x-ravifi-client';
export const CLIENT_HEADER_VALUE = '1';
export const SESSION_COOKIE = 'ravifi_session';
