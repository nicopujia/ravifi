import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import type { SnapshotInput } from '../api/index.js';
import {
  accountDeletionSchema,
  emailSchema,
  emailVerificationSchema,
  importConfirmSchema,
  issuesFromZodError,
  normalizeEmail,
  normalizeUsername,
  parseSnapshotFormValues,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  passwordSchema,
  projectInputSchema,
  pushSubscriptionInputSchema,
  pushSubscriptionPatchSchema,
  registrationSchema,
  RESERVED_USERNAMES,
  signInSchema,
  snapshotInputSchema,
  USERNAME_PATTERN,
  usernameSchema,
  type SnapshotFormValues,
} from './index.js';

function issuesOf<T>(schema: z.ZodType<T>, value: unknown): Record<string, string> {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected failure, got ${JSON.stringify(result.data)}`);
  return issuesFromZodError(result.error);
}

/** The code of a scalar (pathless) schema failure. */
function codeOf<T>(schema: z.ZodType<T>, value: unknown): string | undefined {
  return issuesOf(schema, value)['_'];
}

function parsed<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(`expected success, got ${JSON.stringify(issuesFromZodError(result.error))}`);
  }
  return result.data;
}

const validSnapshot: SnapshotInput = {
  date: '2026-03-14',
  weightKg: '82.4',
  pullUps: 12,
  pushUps: 40,
  pistolSquatsLeft: 6,
  pistolSquatsRight: 5,
  runSeconds: 267,
  notesMarkdown: '**good day**',
};

const blankForm: SnapshotFormValues = {
  date: '2026-03-14',
  weightKg: '',
  pullUps: '',
  pushUps: '',
  pistolSquatsLeft: '',
  pistolSquatsRight: '',
  runSeconds: '',
  notesMarkdown: '',
};

/* ------------------------------------------------------------------ *
 * usernames
 * ------------------------------------------------------------------ */

describe('usernameSchema', () => {
  it('accepts URL-safe identifiers of 2 to 30 characters', () => {
    for (const username of [
      'ab',
      'a1',
      'Nico',
      'nico_pujia',
      'nico-pujia',
      '9lives',
      'a'.repeat(30),
      'A_-_B',
    ]) {
      expect(parsed(usernameSchema, username)).toBe(username);
    }
  });

  it('trims surrounding whitespace', () => {
    expect(parsed(usernameSchema, '  nico  ')).toBe('nico');
  });

  it('rejects names that are too short or too long', () => {
    expect(codeOf(usernameSchema, 'a')).toBe('username_invalid');
    expect(codeOf(usernameSchema, '')).toBe('username_invalid');
    expect(codeOf(usernameSchema, 'a'.repeat(31))).toBe('username_invalid');
  });

  it('rejects a non-alphanumeric first character', () => {
    expect(codeOf(usernameSchema, '-bob')).toBe('username_invalid');
    expect(codeOf(usernameSchema, '_bob')).toBe('username_invalid');
  });

  it('rejects characters outside [A-Za-z0-9_-]', () => {
    for (const username of ['bo b', 'bób', 'bob.smith', 'bob@home', 'bob/api', 'emoji🙂']) {
      expect(codeOf(usernameSchema, username)).toBe('username_invalid');
    }
  });

  it('rejects reserved names case-insensitively', () => {
    // 'u' is unreachable here: one character fails the length rule first.
    for (const username of ['api', 'API', 'Sign-In', 'settings', 'RAVIFI', 'me', 'new']) {
      expect(codeOf(usernameSchema, username)).toBe('username_reserved');
    }
  });

  it('rejects non-strings', () => {
    expect(codeOf(usernameSchema, 42)).toBe('username_invalid');
    expect(codeOf(usernameSchema, undefined)).toBe('username_invalid');
  });
});

describe('RESERVED_USERNAMES', () => {
  it('covers every top-level route segment and API/asset path', () => {
    for (const reserved of [
      'api',
      'u',
      'docs',
      'assets',
      'icons',
      'sign-in',
      'signin',
      'create-account',
      'register',
      'verify-email',
      'forgot-password',
      'reset-password',
      'setup',
      'timeline',
      'snapshots',
      'compare',
      'charts',
      'settings',
      'admin',
      'robots',
      'sw',
      'manifest',
      'health',
      'about',
      'help',
      'support',
      'static',
      'public',
      'www',
      'mail',
      'root',
      'ravifi',
      'me',
      'new',
      'edit',
      'delete',
      'login',
      'logout',
      'account',
      'profile',
    ]) {
      expect(RESERVED_USERNAMES).toContain(reserved);
    }
  });

  it('is lower case and free of duplicates', () => {
    for (const reserved of RESERVED_USERNAMES) {
      expect(reserved).toBe(reserved.toLowerCase());
    }
    expect(new Set(RESERVED_USERNAMES).size).toBe(RESERVED_USERNAMES.length);
  });
});

describe('USERNAME_PATTERN', () => {
  it('matches the documented shape', () => {
    expect(USERNAME_PATTERN.test('nico_pujia')).toBe(true);
    expect(USERNAME_PATTERN.test('-nico')).toBe(false);
  });
});

describe('normalizeUsername / normalizeEmail', () => {
  it('lower-cases the username', () => {
    expect(normalizeUsername('NicoPujia')).toBe('nicopujia');
    expect(normalizeUsername('  Nico  ')).toBe('nico');
  });

  it('trims and lower-cases the email', () => {
    expect(normalizeEmail('  Nico@Example.COM \n')).toBe('nico@example.com');
  });
});

/* ------------------------------------------------------------------ *
 * password and email
 * ------------------------------------------------------------------ */

describe('passwordSchema', () => {
  it('accepts 10 to 200 characters with no composition rule', () => {
    expect(parsed(passwordSchema, 'a'.repeat(10))).toBe('a'.repeat(10));
    expect(parsed(passwordSchema, 'a'.repeat(200))).toBe('a'.repeat(200));
    expect(parsed(passwordSchema, '          ')).toBe('          ');
  });

  it('rejects shorter and longer secrets', () => {
    expect(codeOf(passwordSchema, 'a'.repeat(9))).toBe('password_too_short');
    expect(codeOf(passwordSchema, '')).toBe('password_too_short');
    expect(codeOf(passwordSchema, 'a'.repeat(201))).toBe('password_too_long');
  });
});

describe('emailSchema', () => {
  it('accepts and trims plausible addresses', () => {
    expect(parsed(emailSchema, 'nico@example.com')).toBe('nico@example.com');
    expect(parsed(emailSchema, '  Nico+tag@Example.co.uk  ')).toBe('Nico+tag@Example.co.uk');
  });

  it('rejects malformed addresses', () => {
    for (const email of ['', 'nico', 'nico@', '@example.com', 'nico example@x.com']) {
      expect(codeOf(emailSchema, email)).toBe('email_invalid');
    }
  });

  it('rejects addresses over 254 characters', () => {
    expect(codeOf(emailSchema, `${'a'.repeat(250)}@example.com`)).toBe('email_too_long');
  });
});

describe('auth schemas', () => {
  it('registration combines username, email and password', () => {
    expect(
      parsed(registrationSchema, {
        username: 'nico',
        email: ' Nico@Example.com ',
        password: 'correct horse battery',
      }),
    ).toEqual({ username: 'nico', email: 'Nico@Example.com', password: 'correct horse battery' });
  });

  it('registration reports every offending field at once', () => {
    expect(
      issuesOf(registrationSchema, { username: 'api', email: 'nope', password: 'short' }),
    ).toEqual({
      username: 'username_reserved',
      email: 'email_invalid',
      password: 'password_too_short',
    });
  });

  it('sign-in does not leak the password policy', () => {
    expect(parsed(signInSchema, { email: 'nico@example.com', password: 'old' })).toEqual({
      email: 'nico@example.com',
      password: 'old',
    });
    expect(issuesOf(signInSchema, { email: 'nico@example.com', password: '' })).toEqual({
      password: 'password_required',
    });
  });

  it('token flows require a token', () => {
    expect(parsed(emailVerificationSchema, { token: 'abc' })).toEqual({ token: 'abc' });
    expect(issuesOf(emailVerificationSchema, { token: '   ' })).toEqual({
      token: 'token_required',
    });
    expect(parsed(passwordResetRequestSchema, { email: 'nico@example.com' })).toEqual({
      email: 'nico@example.com',
    });
    expect(
      parsed(passwordResetConfirmSchema, { token: 'abc', password: 'a'.repeat(10) }),
    ).toEqual({ token: 'abc', password: 'a'.repeat(10) });
    expect(issuesOf(passwordResetConfirmSchema, { token: '', password: 'short' })).toEqual({
      token: 'token_required',
      password: 'password_too_short',
    });
  });

  it('account deletion requires the password and the typed username', () => {
    expect(parsed(accountDeletionSchema, { password: 'pw', usernameConfirmation: 'nico' })).toEqual({
      password: 'pw',
      usernameConfirmation: 'nico',
    });
    expect(issuesOf(accountDeletionSchema, { password: '', usernameConfirmation: ' ' })).toEqual({
      password: 'password_required',
      usernameConfirmation: 'username_confirmation_required',
    });
  });
});

/* ------------------------------------------------------------------ *
 * project
 * ------------------------------------------------------------------ */

describe('projectInputSchema', () => {
  it('accepts a trimmed name, a valid start date and a positive duration', () => {
    expect(
      parsed(projectInputSchema, {
        name: '  Ravifi 300  ',
        startDate: '2026-01-01',
        durationDays: 300,
      }),
    ).toEqual({ name: 'Ravifi 300', startDate: '2026-01-01', durationDays: 300 });
  });

  it('rejects a blank or whitespace-only name', () => {
    expect(issuesOf(projectInputSchema, { name: '', startDate: '2026-01-01', durationDays: 1 })).toEqual(
      { name: 'project_name_required' },
    );
    expect(
      issuesOf(projectInputSchema, { name: '   ', startDate: '2026-01-01', durationDays: 1 }),
    ).toEqual({ name: 'project_name_required' });
    expect(
      issuesOf(projectInputSchema, { startDate: '2026-01-01', durationDays: 1 }),
    ).toEqual({ name: 'project_name_required' });
  });

  it('accepts an 80 character name and rejects 81', () => {
    expect(
      parsed(projectInputSchema, {
        name: 'n'.repeat(80),
        startDate: '2026-01-01',
        durationDays: 1,
      }).name,
    ).toBe('n'.repeat(80));
    expect(
      issuesOf(projectInputSchema, {
        name: 'n'.repeat(81),
        startDate: '2026-01-01',
        durationDays: 1,
      }),
    ).toEqual({ name: 'project_name_too_long' });
  });

  it('rejects an invalid start date', () => {
    for (const startDate of ['2026-02-30', '01/01/2026', '2026-1-1', '', 20260101]) {
      expect(
        issuesOf(projectInputSchema, { name: 'Ravifi', startDate, durationDays: 300 }),
      ).toEqual({ startDate: 'date_invalid_format' });
    }
  });

  it('rejects a range whose last day leaves the calendar instead of throwing later', () => {
    // Every stated rule of `functional/02` § Project setup is satisfied — a name, a valid start
    // date, a positive whole-number duration — and `projectRange` still cannot express the last
    // day, so accepting it would turn the next read of the project into a 500.
    expect(
      issuesOf(projectInputSchema, { name: 'Ravifi', startDate: '9999-12-31', durationDays: 300 }),
    ).toEqual({ durationDays: 'duration_invalid' });
    expect(
      parsed(projectInputSchema, { name: 'Ravifi', startDate: '9999-12-31', durationDays: 1 })
        .durationDays,
    ).toBe(1);
  });

  it('rejects durations below 1, above 36500, or non-integer', () => {
    for (const durationDays of [0, -1, 1.5, 36501, '300', Number.NaN]) {
      expect(
        issuesOf(projectInputSchema, { name: 'Ravifi', startDate: '2026-01-01', durationDays }),
      ).toEqual({ durationDays: 'duration_invalid' });
    }
    expect(
      parsed(projectInputSchema, { name: 'Ravifi', startDate: '2026-01-01', durationDays: 1 })
        .durationDays,
    ).toBe(1);
    expect(
      parsed(projectInputSchema, { name: 'Ravifi', startDate: '2026-01-01', durationDays: 36500 })
        .durationDays,
    ).toBe(36500);
  });
});

/* ------------------------------------------------------------------ *
 * snapshot input
 * ------------------------------------------------------------------ */

describe('snapshotInputSchema', () => {
  it('accepts a fully filled snapshot', () => {
    expect(parsed(snapshotInputSchema, validSnapshot)).toEqual(validSnapshot);
  });

  it('accepts an all-blank snapshot: only the date is mandatory', () => {
    const blank: SnapshotInput = {
      date: '2026-03-14',
      weightKg: null,
      pullUps: null,
      pushUps: null,
      pistolSquatsLeft: null,
      pistolSquatsRight: null,
      runSeconds: null,
      notesMarkdown: null,
    };
    expect(parsed(snapshotInputSchema, blank)).toEqual(blank);
  });

  it('keeps a tested zero as the number 0 and never as null', () => {
    const result = parsed(snapshotInputSchema, {
      ...validSnapshot,
      pullUps: 0,
      pushUps: 0,
      pistolSquatsLeft: 0,
      pistolSquatsRight: 0,
    });
    expect(result.pullUps).toBe(0);
    expect(result.pushUps).toBe(0);
    expect(result.pistolSquatsLeft).toBe(0);
    expect(result.pistolSquatsRight).toBe(0);
  });

  it('rejects an invalid or missing date', () => {
    for (const date of ['2026-02-30', '14-03-2026', '', null, undefined]) {
      expect(issuesOf(snapshotInputSchema, { ...validSnapshot, date })).toEqual({
        date: 'date_invalid_format',
      });
    }
  });

  it('requires canonical weight text', () => {
    expect(parsed(snapshotInputSchema, { ...validSnapshot, weightKg: '0.5' }).weightKg).toBe('0.5');
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, weightKg: '82.40' })).toEqual({
      weightKg: 'weight_invalid_format',
    });
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, weightKg: 82.4 })).toEqual({
      weightKg: 'weight_invalid_format',
    });
  });

  it('rejects a four-decimal weight', () => {
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, weightKg: '82.4001' })).toEqual({
      weightKg: 'weight_too_precise',
    });
  });

  it('rejects non-positive and oversized weights', () => {
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, weightKg: '0' })).toEqual({
      weightKg: 'weight_not_positive',
    });
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, weightKg: '-5' })).toEqual({
      weightKg: 'weight_invalid_format',
    });
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, weightKg: '2000.5' })).toEqual({
      weightKg: 'weight_too_large',
    });
  });

  it('rejects rep values that are not whole numbers in 0..10000', () => {
    expect(parsed(snapshotInputSchema, { ...validSnapshot, pullUps: 10000 }).pullUps).toBe(10000);
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, pullUps: 10001 })).toEqual({
      pullUps: 'reps_too_large',
    });
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, pushUps: -1 })).toEqual({
      pushUps: 'reps_negative',
    });
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, pistolSquatsLeft: 3.5 })).toEqual({
      pistolSquatsLeft: 'reps_invalid_format',
    });
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, pistolSquatsRight: '5' })).toEqual({
      pistolSquatsRight: 'reps_invalid_format',
    });
  });

  it('bounds runSeconds to 1..59999 whole seconds', () => {
    expect(parsed(snapshotInputSchema, { ...validSnapshot, runSeconds: 1 }).runSeconds).toBe(1);
    expect(parsed(snapshotInputSchema, { ...validSnapshot, runSeconds: 59999 }).runSeconds).toBe(
      59999,
    );
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, runSeconds: 0 })).toEqual({
      runSeconds: 'run_not_positive',
    });
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, runSeconds: -30 })).toEqual({
      runSeconds: 'run_not_positive',
    });
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, runSeconds: 60000 })).toEqual({
      runSeconds: 'run_too_large',
    });
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, runSeconds: 267.5 })).toEqual({
      runSeconds: 'run_invalid_format',
    });
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, runSeconds: '4:27' })).toEqual({
      runSeconds: 'run_invalid_format',
    });
  });

  it('bounds notes at 20000 characters', () => {
    expect(
      parsed(snapshotInputSchema, { ...validSnapshot, notesMarkdown: 'n'.repeat(20000) })
        .notesMarkdown,
    ).toBe('n'.repeat(20000));
    expect(
      issuesOf(snapshotInputSchema, { ...validSnapshot, notesMarkdown: 'n'.repeat(20001) }),
    ).toEqual({ notesMarkdown: 'notes_too_long' });
  });

  it('reports several bad fields at once without losing any', () => {
    expect(
      issuesOf(snapshotInputSchema, {
        ...validSnapshot,
        weightKg: '0',
        pullUps: -2,
        runSeconds: 0,
      }),
    ).toEqual({ weightKg: 'weight_not_positive', pullUps: 'reps_negative', runSeconds: 'run_not_positive' });
  });
});

/* ------------------------------------------------------------------ *
 * form parsing
 * ------------------------------------------------------------------ */

describe('parseSnapshotFormValues', () => {
  it('turns blank and whitespace-only strings into null', () => {
    const result = parseSnapshotFormValues({
      ...blankForm,
      weightKg: '   ',
      pullUps: '',
      pushUps: '  \t ',
      pistolSquatsLeft: '',
      pistolSquatsRight: '\n',
      runSeconds: '   ',
      notesMarkdown: '   \n  ',
    });
    expect(result).toEqual({
      ok: true,
      value: {
        date: '2026-03-14',
        weightKg: null,
        pullUps: null,
        pushUps: null,
        pistolSquatsLeft: null,
        pistolSquatsRight: null,
        runSeconds: null,
        notesMarkdown: null,
      },
    });
  });

  it("turns '0' into the number 0, not null", () => {
    const result = parseSnapshotFormValues({
      ...blankForm,
      pullUps: '0',
      pushUps: ' 0 ',
      pistolSquatsLeft: '0',
      pistolSquatsRight: '',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected success');
    expect(result.value.pullUps).toBe(0);
    expect(result.value.pushUps).toBe(0);
    expect(result.value.pistolSquatsLeft).toBe(0);
    expect(result.value.pistolSquatsRight).toBeNull();
  });

  it('canonicalises the weight and converts m:ss to seconds', () => {
    const result = parseSnapshotFormValues({
      ...blankForm,
      weightKg: ' 82.40 ',
      runSeconds: '7:05',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected success');
    expect(result.value.weightKg).toBe('82.4');
    expect(result.value.runSeconds).toBe(425);
  });

  it('preserves the Markdown source verbatim', () => {
    const notes = '  # Heading\n\n- item  ';
    const result = parseSnapshotFormValues({ ...blankForm, notesMarkdown: notes });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected success');
    expect(result.value.notesMarkdown).toBe(notes);
  });

  it('trims the date and rejects a blank or malformed one', () => {
    const trimmed = parseSnapshotFormValues({ ...blankForm, date: ' 2026-03-14 ' });
    expect(trimmed.ok).toBe(true);
    if (!trimmed.ok) throw new Error('expected success');
    expect(trimmed.value.date).toBe('2026-03-14');

    expect(parseSnapshotFormValues({ ...blankForm, date: '' })).toEqual({
      ok: false,
      fields: { date: 'date_invalid_format' },
    });
    expect(parseSnapshotFormValues({ ...blankForm, date: '14/03/2026' })).toEqual({
      ok: false,
      fields: { date: 'date_invalid_format' },
    });
  });

  it('returns field-keyed codes for unparseable values', () => {
    expect(parseSnapshotFormValues({ ...blankForm, weightKg: 'abc' })).toEqual({
      ok: false,
      fields: { weightKg: 'weight_invalid_format' },
    });
    expect(parseSnapshotFormValues({ ...blankForm, weightKg: '0' })).toEqual({
      ok: false,
      fields: { weightKg: 'weight_not_positive' },
    });
    expect(parseSnapshotFormValues({ ...blankForm, weightKg: '1.2345' })).toEqual({
      ok: false,
      fields: { weightKg: 'weight_too_precise' },
    });
    expect(parseSnapshotFormValues({ ...blankForm, pullUps: '3.5' })).toEqual({
      ok: false,
      fields: { pullUps: 'reps_invalid_format' },
    });
    expect(parseSnapshotFormValues({ ...blankForm, pushUps: '-1' })).toEqual({
      ok: false,
      fields: { pushUps: 'reps_negative' },
    });
    expect(parseSnapshotFormValues({ ...blankForm, runSeconds: '0:00' })).toEqual({
      ok: false,
      fields: { runSeconds: 'run_not_positive' },
    });
    expect(parseSnapshotFormValues({ ...blankForm, runSeconds: '5:60' })).toEqual({
      ok: false,
      fields: { runSeconds: 'run_seconds_out_of_range' },
    });
    expect(parseSnapshotFormValues({ ...blankForm, runSeconds: '427' })).toEqual({
      ok: false,
      fields: { runSeconds: 'run_invalid_format' },
    });
  });

  it('reports every offending field so the form can mark them all', () => {
    expect(
      parseSnapshotFormValues({
        ...blankForm,
        date: 'nope',
        weightKg: '-2',
        pistolSquatsRight: 'x',
      }),
    ).toEqual({
      ok: false,
      fields: {
        date: 'date_invalid_format',
        weightKg: 'weight_invalid_format',
        pistolSquatsRight: 'reps_invalid_format',
      },
    });
  });

  it('applies the schema rules the codecs do not own', () => {
    expect(parseSnapshotFormValues({ ...blankForm, notesMarkdown: 'n'.repeat(20001) })).toEqual({
      ok: false,
      fields: { notesMarkdown: 'notes_too_long' },
    });
  });

  it('produces a value the API schema accepts', () => {
    const result = parseSnapshotFormValues({
      date: '2026-03-14',
      weightKg: '82.400',
      pullUps: '0',
      pushUps: '40',
      pistolSquatsLeft: '',
      pistolSquatsRight: '5',
      runSeconds: '4:27',
      notesMarkdown: 'ok',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected success');
    expect(parsed(snapshotInputSchema, result.value)).toEqual(result.value);
  });
});

/* ------------------------------------------------------------------ *
 * push and import
 * ------------------------------------------------------------------ */

describe('pushSubscriptionInputSchema', () => {
  const valid = {
    endpoint: 'https://push.example.com/send/abc123',
    keys: { p256dh: 'BPk', auth: 'aX9' },
    timeZone: 'Europe/Madrid',
  };

  it('accepts a well-formed subscription', () => {
    expect(parsed(pushSubscriptionInputSchema, valid)).toEqual(valid);
  });

  it('rejects a malformed endpoint, key or time zone', () => {
    expect(issuesOf(pushSubscriptionInputSchema, { ...valid, endpoint: 'not-a-url' })).toEqual({
      endpoint: 'endpoint_invalid',
    });
    expect(
      issuesOf(pushSubscriptionInputSchema, { ...valid, keys: { p256dh: '', auth: 'aX9' } }),
    ).toEqual({ 'keys.p256dh': 'push_key_invalid' });
    expect(issuesOf(pushSubscriptionInputSchema, { ...valid, timeZone: 'Europe / Madrid' })).toEqual(
      { timeZone: 'time_zone_invalid' },
    );
  });

  it('patches accept either field alone', () => {
    expect(parsed(pushSubscriptionPatchSchema, { enabled: false })).toEqual({ enabled: false });
    expect(parsed(pushSubscriptionPatchSchema, { timeZone: 'UTC' })).toEqual({ timeZone: 'UTC' });
    expect(issuesOf(pushSubscriptionPatchSchema, { enabled: 'yes' })).toEqual({
      enabled: 'enabled_invalid',
    });
  });
});

describe('importConfirmSchema', () => {
  it('accepts both conflict policies', () => {
    expect(parsed(importConfirmSchema, { stagingId: 'S1', conflictPolicy: 'skip' })).toEqual({
      stagingId: 'S1',
      conflictPolicy: 'skip',
    });
    expect(parsed(importConfirmSchema, { stagingId: 'S1', conflictPolicy: 'replace' })).toEqual({
      stagingId: 'S1',
      conflictPolicy: 'replace',
    });
  });

  it('rejects an unknown policy or a missing staging id', () => {
    expect(issuesOf(importConfirmSchema, { stagingId: 'S1', conflictPolicy: 'merge' })).toEqual({
      conflictPolicy: 'conflict_policy_invalid',
    });
    expect(issuesOf(importConfirmSchema, { stagingId: '  ', conflictPolicy: 'skip' })).toEqual({
      stagingId: 'staging_id_required',
    });
  });
});

/* ------------------------------------------------------------------ *
 * issue flattening
 * ------------------------------------------------------------------ */

describe('issuesFromZodError', () => {
  it('keys single-segment paths by the API field name', () => {
    expect(issuesOf(snapshotInputSchema, { ...validSnapshot, weightKg: '0' })).toEqual({
      weightKg: 'weight_not_positive',
    });
  });

  it("joins nested paths with '.'", () => {
    expect(
      issuesOf(pushSubscriptionInputSchema, {
        endpoint: 'https://push.example.com/send/abc123',
        keys: { p256dh: 'BPk', auth: '' },
        timeZone: 'UTC',
      }),
    ).toEqual({ 'keys.auth': 'push_key_invalid' });
  });

  it("keys a whole-object issue as '_'", () => {
    expect(codeOf(usernameSchema, 'api')).toBe('username_reserved');
  });

  it('keeps the first issue per field', () => {
    const result = emailSchema.safeParse(`${'a'.repeat(250)}@ex ample.com`);
    expect(result.success).toBe(false);
    if (result.success) throw new Error('expected failure');
    expect(result.error.issues.length).toBeGreaterThan(1);
    expect(issuesFromZodError(result.error)).toEqual({ _: 'email_too_long' });
  });
});
