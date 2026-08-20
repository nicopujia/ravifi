/**
 * The one place stable codes become English sentences.
 *
 * The API returns codes, never prose the client parses
 * (`architecture/04-api-contract.md` § Error envelope), and `@ravifi/shared` reports the same
 * codes from its metric codecs, its zod schemas and its CSV row parsers. Every one of them is
 * answered here with a plain, specific sentence — "Weight must be greater than zero", never
 * "Invalid input" — so a message is written once and cannot drift between two views.
 *
 * An unknown code falls back to something honest rather than to a guess: the fallback says the
 * value was rejected and shows the code, because inventing a reason is worse than admitting one
 * is missing.
 */

import type { ApiErrorCode } from '@ravifi/shared';
import { ApiError, NetworkError } from './api';

/* ------------------------------------------------------------------ *
 * Field and row issue codes
 * ------------------------------------------------------------------ */

/**
 * Every stable issue code the product can produce, in one map.
 *
 * Sources, in order: the `FieldIssueCode` union of `shared/src/metrics`; the zod schema messages
 * of `shared/src/validation`; the row and header codes of `shared/src/csv`; the file-level and
 * row-level codes the import pipeline adds (`architecture/08-import-export-pipeline.md`).
 */
const FIELD_MESSAGES: Record<string, string> = {
  /* -- weight -------------------------------------------------------- */
  weight_invalid_format:
    'Write weight as a plain number in kilograms, such as 82.4. Leave it empty if you did not weigh yourself.',
  weight_not_positive: 'Weight must be greater than zero.',
  weight_too_large: 'Weight must be 2000 kg or less.',
  weight_too_precise: 'Weight can have at most three decimal places.',

  /* -- repetitions --------------------------------------------------- */
  reps_invalid_format:
    'Write repetitions as a whole number, such as 12. Leave it empty if you did not test this exercise.',
  reps_negative: 'Repetitions cannot be negative. Write 0 for a tested zero.',
  reps_too_large: 'Repetitions must be 10000 or fewer.',

  /* -- 1 km run ------------------------------------------------------ */
  run_invalid_format: 'Write the run time as minutes and seconds, such as 4:30.',
  run_seconds_out_of_range: 'The seconds part of the run time must be between 00 and 59.',
  run_not_positive: 'The run time must be greater than zero.',
  run_too_large: 'The run time must be under 1000 minutes.',

  /* -- dates --------------------------------------------------------- */
  date_invalid_format: 'Write the date as YYYY-MM-DD, such as 2026-09-12.',
  date_outside_project: 'This date is outside your project range.',
  date_required: 'Choose a date for this snapshot.',

  /* -- notes --------------------------------------------------------- */
  notes_invalid: 'Notes must be text.',
  notes_too_long: 'Notes must be 20000 characters or fewer.',

  /* -- project ------------------------------------------------------- */
  project_name_required: 'Give the project a name.',
  project_name_too_long: 'The project name must be 80 characters or fewer.',
  duration_invalid: 'The duration must be a whole number of days between 1 and 36500.',

  /* -- identity ------------------------------------------------------ */
  username_invalid:
    'Usernames are 2 to 30 characters, using letters, digits, hyphens and underscores, and start with a letter or digit.',
  username_reserved: 'That username is reserved. Choose another one.',
  username_confirmation_required: 'Type your username to confirm.',
  email_invalid: 'Enter a valid email address.',
  email_too_long: 'The email address must be 254 characters or fewer.',
  password_required: 'Enter your password.',
  password_too_short: 'The password must be at least 10 characters.',
  password_too_long: 'The password must be 200 characters or fewer.',
  token_required: 'This link is missing its token. Open the link from your email again.',

  /* -- snapshot save (multipart parts) ------------------------------- */
  payload_required: 'The snapshot data did not reach the server. Try saving again.',
  payload_invalid: 'The snapshot data could not be read. Try saving again.',
  photo_required: 'Add a photo before saving this snapshot.',
  not_found: 'That item no longer exists.',

  /* -- reminders ----------------------------------------------------- */
  endpoint_invalid: 'This browser sent an unusable notification address. Try enabling reminders again.',
  endpoint_too_long: 'This browser sent a notification address that is too long to store.',
  push_key_invalid: 'This browser sent unusable notification keys. Try enabling reminders again.',
  time_zone_invalid: 'This installation reported a time zone Ravifi does not recognise.',
  enabled_invalid: 'The reminder setting must be on or off.',

  /* -- import confirmation ------------------------------------------- */
  staging_id_required: 'This import preview expired. Upload the file again.',
  conflict_policy_invalid: 'Choose whether to skip or replace conflicting dates.',

  /* -- CSV headers and rows (shared/src/csv) ------------------------- */
  headers_missing: 'The file is missing required columns.',
  headers_duplicated: 'The file has the same column more than once.',
  format_version_unsupported: 'This row does not use format version 1.',
  record_type_unknown: 'The record type must be project or snapshot.',
  project_columns_not_blank: 'Project columns must be empty on a snapshot row.',
  snapshot_columns_not_blank: 'Snapshot columns must be empty on the project row.',
  project_start_date_invalid: 'The project start date must be written as YYYY-MM-DD.',
  project_duration_invalid: 'The project duration must be a whole number of days of at least 1.',
  snapshot_date_invalid: 'The snapshot date must be written as YYYY-MM-DD.',
  snapshot_date_duplicated: 'Another row in this file already uses this date.',

  /* -- import photo resolution --------------------------------------- */
  photo_not_supported_in_csv:
    'A plain CSV carries no photos, so this row must leave the photo column empty. Import a ZIP archive to bring photos with it.',
  photo_path_unsafe: 'The photo path must stay inside the archive, as photos/YYYY-MM-DD.jpg.',
  photo_entry_missing: 'The archive has no photo file at this path.',
  photo_undecodable: 'The photo file in the archive could not be read as an image.',

  /* -- import file-level failures ------------------------------------ */
  file_empty: 'The uploaded file is empty.',
  file_unreadable: 'The uploaded file could not be read.',
  zip_unreadable: 'The ZIP archive could not be opened.',
  zip_missing_snapshots_csv: 'The ZIP archive does not contain snapshots.csv.',
  csv_empty: 'The CSV file has no rows.',
  csv_unreadable: 'The CSV file could not be read as text.',
  project_row_missing: 'The file has no project row.',
  project_row_duplicated: 'The file has more than one project row.',
  project_row_invalid: 'The project row in the file is not valid.',
};

/** True when a stable code has a written sentence; used by the coverage test. */
export function hasFieldMessage(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(FIELD_MESSAGES, code);
}

/** Every code this module answers, for tests and for the docs pages. */
export function knownFieldCodes(): string[] {
  return Object.keys(FIELD_MESSAGES);
}

export function messageForFieldCode(code: string): string {
  return FIELD_MESSAGES[code] ?? `That value was not accepted (${code}).`;
}

/* ------------------------------------------------------------------ *
 * API error codes
 * ------------------------------------------------------------------ */

const API_MESSAGES: Record<ApiErrorCode, string> = {
  validation_failed: 'Some of the values are not valid. Check the highlighted fields.',
  unauthenticated: 'Your session has ended. Sign in again to continue.',
  email_unverified: 'Verify your email address before doing that.',
  forbidden: 'You do not have access to that.',
  not_found: 'That item does not exist.',
  username_taken: 'That username is already taken.',
  email_taken: 'That email address is already registered.',
  invalid_credentials: 'That email and password combination is not correct.',
  invalid_token: 'That link is invalid or has expired. Request a new one.',
  snapshot_date_conflict: 'A snapshot already exists for that date.',
  project_range_conflict:
    'Some existing snapshots would fall outside the new project range. Move or delete them first.',
  photo_required: 'This snapshot needs a photo before it can be saved.',
  photo_unprocessable: 'That image could not be processed. Choose a different photo.',
  import_file_invalid: 'That file is not a valid Ravifi export.',
  import_range_conflict:
    'The file describes a project range that would leave existing snapshots outside it.',
  import_staging_expired: 'This import preview expired. Upload the file again.',
  no_active_project: 'This account has no active project yet.',
  payload_too_large: 'That upload is larger than the allowed size.',
  rate_limited: 'Too many attempts. Wait a little and try again.',
  internal_error: 'Something went wrong on the server. Nothing else was changed by this request.',
};

/** True when an API code has a written sentence; used by the coverage test. */
export function hasApiMessage(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(API_MESSAGES, code);
}

/**
 * The sentence for anything a request can throw.
 *
 * A {@link NetworkError} never claims the write was rejected, and never claims it was saved: the
 * request may not have reached the server at all (`functional/06` § Connectivity and offline
 * state).
 */
export function messageForApiError(error: unknown): string {
  if (error instanceof NetworkError) {
    return 'Ravifi cannot reach the server. Check your connection and try again.';
  }

  if (error instanceof ApiError) {
    if (error.code === 'validation_failed' && error.fields) {
      const codes = Object.values(error.fields);
      const only = codes.length === 1 ? codes[0] : undefined;
      if (only !== undefined) return messageForFieldCode(only);
    }

    // A `project_range_conflict` normally names the snapshot dates that block the range. `POST
    // /api/project` reuses the code with an EMPTY `blockingDates` for the other 409 the contract
    // gives that route — the account already has a project (`architecture/04` § Project) — and
    // that is a different sentence, not a range problem: `functional/02` § Project setup says an
    // account has one active project and Ravifi does not create additional concurrent ones.
    if (error.code === 'project_range_conflict') {
      const blocking = error.details?.['blockingDates'];
      if (Array.isArray(blocking) && blocking.length === 0) {
        return 'This account already has an active project. Ravifi keeps one project per account.';
      }
    }

    if (error.code === 'import_file_invalid') {
      const reason = error.details?.['reason'];
      if (typeof reason === 'string' && hasFieldMessage(reason)) {
        return `${API_MESSAGES.import_file_invalid} ${messageForFieldCode(reason)}`;
      }
    }

    return API_MESSAGES[error.code] ?? 'The server rejected that request.';
  }

  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'That request was cancelled.';
  }

  return 'Something went wrong. Try again.';
}

/* ------------------------------------------------------------------ *
 * Import row issues
 * ------------------------------------------------------------------ */

/** API field name -> the label the import preview shows in front of the sentence. */
const IMPORT_FIELD_LABELS: Record<string, string> = {
  formatVersion: 'Format version',
  recordType: 'Record type',
  name: 'Project name',
  startDate: 'Project start date',
  durationDays: 'Project duration',
  date: 'Snapshot date',
  weightKg: 'Weight',
  pullUps: 'Pull-ups',
  pushUps: 'Push-ups',
  pistolSquatsLeft: 'Left pistol squats',
  pistolSquatsRight: 'Right pistol squats',
  runSeconds: '1 km run time',
  notesMarkdown: 'Notes',
  photoFile: 'Photo file',
};

/** One row issue as a sentence, prefixed by the column it belongs to when there is one. */
export function messageForImportIssue(issue: { field?: string; code: string }): string {
  const sentence = messageForFieldCode(issue.code);
  const label = issue.field === undefined ? undefined : IMPORT_FIELD_LABELS[issue.field];
  return label === undefined ? sentence : `${label}: ${sentence}`;
}
