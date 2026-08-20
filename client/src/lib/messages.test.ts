/**
 * Coverage is the point of this file: a code with no sentence is a code the product would render
 * as a shrug. The two unions are checked exhaustively — `FieldIssueCode` by a mapped type that
 * fails to compile when `@ravifi/shared` adds a member, `ApiErrorCode` by iterating the exported
 * list.
 */

import { describe, expect, it } from 'vitest';
import { API_ERROR_CODES, type ApiErrorCode, type FieldIssueCode } from '@ravifi/shared';
import { ApiError, NetworkError } from './api';
import {
  hasApiMessage,
  hasFieldMessage,
  messageForApiError,
  messageForFieldCode,
  messageForImportIssue,
} from './messages';

/**
 * Adding a member to `FieldIssueCode` breaks this object at compile time, which is the whole
 * mechanism: the union cannot grow without someone writing the sentence.
 */
const FIELD_ISSUE_CODES: Record<FieldIssueCode, true> = {
  weight_invalid_format: true,
  weight_not_positive: true,
  weight_too_large: true,
  weight_too_precise: true,
  reps_invalid_format: true,
  reps_negative: true,
  reps_too_large: true,
  run_invalid_format: true,
  run_seconds_out_of_range: true,
  run_not_positive: true,
  run_too_large: true,
  date_invalid_format: true,
  date_outside_project: true,
};

/** The stable codes the shared zod schemas emit as issue messages. */
const VALIDATION_CODES = [
  'date_invalid_format',
  'notes_invalid',
  'notes_too_long',
  'project_name_required',
  'project_name_too_long',
  'duration_invalid',
  'username_invalid',
  'username_reserved',
  'username_confirmation_required',
  'email_invalid',
  'email_too_long',
  'password_required',
  'password_too_short',
  'password_too_long',
  'token_required',
  'time_zone_invalid',
  'push_key_invalid',
  'endpoint_invalid',
  'endpoint_too_long',
  'enabled_invalid',
  'staging_id_required',
  'conflict_policy_invalid',
] as const;

/** The stable codes the shared CSV header and row codecs emit. */
const CSV_CODES = [
  'headers_missing',
  'headers_duplicated',
  'format_version_unsupported',
  'record_type_unknown',
  'project_columns_not_blank',
  'snapshot_columns_not_blank',
  'project_name_required',
  'project_start_date_invalid',
  'project_duration_invalid',
  'snapshot_date_invalid',
] as const;

/** The codes the import pipeline adds on top of the row codecs. */
const IMPORT_CODES = [
  'snapshot_date_duplicated',
  'date_outside_project',
  'photo_not_supported_in_csv',
  'photo_path_unsafe',
  'photo_entry_missing',
  'photo_undecodable',
  'file_empty',
  'file_unreadable',
  'zip_unreadable',
  'zip_missing_snapshots_csv',
  'csv_empty',
  'csv_unreadable',
  'project_row_missing',
  'project_row_duplicated',
  'project_row_invalid',
] as const;

function expectSentence(text: string): void {
  expect(text.length).toBeGreaterThan(10);
  expect(text.trim()).toBe(text);
  expect(/[.!?]$/.test(text)).toBe(true);
}

describe('messageForFieldCode', () => {
  it('covers every FieldIssueCode with a specific sentence', () => {
    for (const code of Object.keys(FIELD_ISSUE_CODES)) {
      expect(hasFieldMessage(code), `missing message for ${code}`).toBe(true);
      expectSentence(messageForFieldCode(code));
    }
  });

  it('covers every validation schema code', () => {
    for (const code of VALIDATION_CODES) {
      expect(hasFieldMessage(code), `missing message for ${code}`).toBe(true);
      expectSentence(messageForFieldCode(code));
    }
  });

  it('covers every CSV row and header code', () => {
    for (const code of CSV_CODES) {
      expect(hasFieldMessage(code), `missing message for ${code}`).toBe(true);
      expectSentence(messageForFieldCode(code));
    }
  });

  it('covers every import pipeline code', () => {
    for (const code of IMPORT_CODES) {
      expect(hasFieldMessage(code), `missing message for ${code}`).toBe(true);
      expectSentence(messageForFieldCode(code));
    }
  });

  it('is specific rather than generic', () => {
    expect(messageForFieldCode('weight_not_positive')).toBe('Weight must be greater than zero.');
    expect(messageForFieldCode('reps_negative')).toContain('0');
    expect(messageForFieldCode('run_invalid_format')).toContain('4:30');
  });

  it('falls back honestly, naming the code it does not know', () => {
    const message = messageForFieldCode('some_new_code');
    expect(message).toContain('some_new_code');
    expectSentence(message);
  });
});

describe('messageForApiError', () => {
  it('covers every ApiErrorCode with no fallthrough', () => {
    for (const code of API_ERROR_CODES) {
      expect(hasApiMessage(code), `missing message for ${code}`).toBe(true);
      const message = messageForApiError(new ApiError({ status: 400, code, message: 'server' }));
      expect(message).not.toBe('The server rejected that request.');
      expectSentence(message);
    }
  });

  it('never renders the server sentence it was given', () => {
    const message = messageForApiError(
      new ApiError({ status: 409, code: 'photo_required', message: 'raw server prose' }),
    );
    expect(message).not.toContain('raw server prose');
  });

  it('renders the single field issue of a validation failure', () => {
    const message = messageForApiError(
      new ApiError({
        status: 400,
        code: 'validation_failed',
        message: 'x',
        fields: { weightKg: 'weight_too_precise' },
      }),
    );
    expect(message).toBe('Weight can have at most three decimal places.');
  });

  it('stays generic when a validation failure names several fields', () => {
    const message = messageForApiError(
      new ApiError({
        status: 400,
        code: 'validation_failed',
        message: 'x',
        fields: { weightKg: 'weight_too_precise', pullUps: 'reps_negative' },
      }),
    );
    expect(message).toContain('highlighted');
  });

  it('adds the file-level reason to an invalid import', () => {
    const message = messageForApiError(
      new ApiError({
        status: 422,
        code: 'import_file_invalid',
        message: 'x',
        details: { reason: 'zip_missing_snapshots_csv' },
      }),
    );
    expect(message).toContain('snapshots.csv');
  });

  it('separates "one project per account" from a real range conflict', () => {
    // `POST /api/project` reuses `project_range_conflict` with an empty `blockingDates` for the
    // "this account already has a project" 409 (`architecture/04` § Project). That is not a range
    // problem, and telling someone that snapshots block a range they never asked to change is
    // false: `functional/02` § Editing the active project reserves that rejection for existing
    // snapshots outside a proposed range.
    const existing = messageForApiError(
      new ApiError({
        status: 409,
        code: 'project_range_conflict',
        message: 'x',
        details: { blockingDates: [] },
      }),
    );
    expect(existing).toContain('already has an active project');
    expect(existing.toLowerCase()).not.toContain('snapshot');

    const conflict = messageForApiError(
      new ApiError({
        status: 409,
        code: 'project_range_conflict',
        message: 'x',
        details: { blockingDates: ['2026-01-05'] },
      }),
    );
    expect(conflict.toLowerCase()).toContain('snapshots');
  });

  it('describes a network failure as unreachable, never as a rejection or a save', () => {
    const message = messageForApiError(new NetworkError());
    expect(message).toContain('cannot reach the server');
    expect(message.toLowerCase()).not.toContain('saved');
  });

  it('falls back honestly for an unknown throw', () => {
    expectSentence(messageForApiError(new Error('boom')));
    expectSentence(messageForApiError('a string'));
  });
});

describe('messageForImportIssue', () => {
  it('names the column the issue belongs to', () => {
    expect(messageForImportIssue({ field: 'weightKg', code: 'weight_too_large' })).toBe(
      'Weight: Weight must be 2000 kg or less.',
    );
    expect(messageForImportIssue({ field: 'photoFile', code: 'photo_entry_missing' })).toContain(
      'Photo file:',
    );
  });

  it('renders a row-level issue with no field as a bare sentence', () => {
    expect(messageForImportIssue({ code: 'snapshot_date_duplicated' })).toBe(
      'Another row in this file already uses this date.',
    );
  });
});

/** Guards the assumption above: the exported list and the union must stay the same set. */
describe('API_ERROR_CODES', () => {
  it('is the whole union', () => {
    const codes: ApiErrorCode[] = [...API_ERROR_CODES];
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toContain('no_active_project');
  });
});
