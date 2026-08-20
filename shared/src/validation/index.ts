/**
 * Zod schemas: the single authority for accept/reject.
 *
 * Both the browser form and the API handler parse with the schemas below, so a
 * value the client accepts can never be rejected by the server and vice versa
 * (`architecture/03-shared-domain-core.md` § validation/).
 *
 * Every issue `message` is a **stable snake_case code**, never a sentence: the
 * API returns it verbatim in `error.fields` and the client renders the human
 * sentence next to the right input (`architecture/04-api-contract.md`
 * § Error envelope). Field keys are the API field names of that same document.
 *
 * Field-level metric limits are not restated here; they are enforced by the
 * codecs in `../metrics/index.js`, which own the canonical forms and codes.
 */

import { z } from 'zod';

import type { ConflictPolicy, ProjectInput, SnapshotInput } from '../api/index.js';
import { isRepresentableProjectRange, isValidDateString } from '../calendar/index.js';
import {
  isCanonicalWeight,
  reps,
  runTime,
  weightKg,
  type ParseResult,
} from '../metrics/index.js';

/* ------------------------------------------------------------------ *
 * Limits
 * ------------------------------------------------------------------ */

/** Repetition counts, matching `reps` in `../metrics/index.js`. */
const REPS_MIN = 0;
const REPS_MAX = 10000;

/** Total run seconds, matching `runTime` in `../metrics/index.js`. */
const RUN_SECONDS_MIN = 1;
const RUN_SECONDS_MAX = 59999;

/** Markdown source kept for re-editing (`functional/03` § Notes and safe Markdown). */
const NOTES_MAX_LENGTH = 20000;

const PROJECT_NAME_MAX_LENGTH = 80;

/** 100 years: a duration this long is a typo, not a project. */
const DURATION_MAX_DAYS = 36500;

const USERNAME_MIN_LENGTH = 2;
const USERNAME_MAX_LENGTH = 30;

const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 200;

/** RFC 5321 maximum reverse-path length. */
const EMAIL_MAX_LENGTH = 254;

const ENDPOINT_MAX_LENGTH = 2048;
const TIME_ZONE_MAX_LENGTH = 64;

/* ------------------------------------------------------------------ *
 * Issue helpers
 * ------------------------------------------------------------------ */

function addCode(ctx: z.RefinementCtx, code: string): void {
  ctx.addIssue({ code: z.ZodIssueCode.custom, message: code });
}

/**
 * Flattens a `ZodError` into the `error.fields` map of the API envelope:
 * field name -> stable issue code.
 *
 * The key is the issue path joined by `'.'`, so a single-segment path yields
 * the API field name itself (`weightKg`) and a nested path stays addressable
 * (`keys.p256dh`). A whole-object issue is keyed `'_'`. The **first** issue per
 * field wins, because a form shows one message per input.
 */
export function issuesFromZodError(err: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.length === 0 ? '_' : issue.path.join('.');
    if (fields[key] === undefined) fields[key] = issue.message;
  }
  return fields;
}

/* ------------------------------------------------------------------ *
 * Snapshot input
 * ------------------------------------------------------------------ */

function refineWeight(value: string, ctx: z.RefinementCtx): void {
  if (isCanonicalWeight(value)) return;
  // Not canonical: report why, or flag the non-canonical spelling ('82.40').
  const result = weightKg.parse(value);
  addCode(ctx, result.ok ? 'weight_invalid_format' : result.code);
}

function refineReps(value: number, ctx: z.RefinementCtx): void {
  if (!Number.isInteger(value)) {
    addCode(ctx, 'reps_invalid_format');
    return;
  }
  if (value < REPS_MIN) {
    addCode(ctx, 'reps_negative');
    return;
  }
  if (value > REPS_MAX) addCode(ctx, 'reps_too_large');
}

function refineRunSeconds(value: number, ctx: z.RefinementCtx): void {
  if (!Number.isInteger(value)) {
    addCode(ctx, 'run_invalid_format');
    return;
  }
  if (value < RUN_SECONDS_MIN) {
    addCode(ctx, 'run_not_positive');
    return;
  }
  if (value > RUN_SECONDS_MAX) addCode(ctx, 'run_too_large');
}

const dateField = z
  .string({ required_error: 'date_invalid_format', invalid_type_error: 'date_invalid_format' })
  .refine((value) => isValidDateString(value), { message: 'date_invalid_format' });

/** Weight arrives as canonical decimal TEXT; `null` means "not tested". */
const weightField = z
  .string({ required_error: 'weight_invalid_format', invalid_type_error: 'weight_invalid_format' })
  .superRefine(refineWeight)
  .nullable();

const repsField = z
  .number({ required_error: 'reps_invalid_format', invalid_type_error: 'reps_invalid_format' })
  .superRefine(refineReps)
  .nullable();

const runSecondsField = z
  .number({ required_error: 'run_invalid_format', invalid_type_error: 'run_invalid_format' })
  .superRefine(refineRunSeconds)
  .nullable();

const notesField = z
  .string({ required_error: 'notes_invalid', invalid_type_error: 'notes_invalid' })
  .max(NOTES_MAX_LENGTH, { message: 'notes_too_long' })
  .nullable();

/**
 * The nine snapshot form fields, already parsed into their transport shape:
 * blank means `null`, a tested zero is the number `0`
 * (`functional/03-snapshots.md` § Snapshot fields and blank semantics).
 *
 * Photo presence is deliberately **not** part of this schema. The interactive
 * create/save requirement is enforced by the create/update service and the
 * client form, because import may create photo-less snapshots
 * (`functional/03` § Snapshot fields and blank semantics).
 *
 * Project-range containment is not checked here either: the schema has no
 * project. Callers combine it with `isWithinProject` from `../calendar`.
 */
export const snapshotInputSchema: z.ZodType<SnapshotInput> = z.object({
  date: dateField,
  weightKg: weightField,
  pullUps: repsField,
  pushUps: repsField,
  pistolSquatsLeft: repsField,
  pistolSquatsRight: repsField,
  runSeconds: runSecondsField,
  notesMarkdown: notesField,
});

/** The raw string values a browser form yields, one per snapshot input field. */
export interface SnapshotFormValues {
  date: string;
  weightKg: string;
  pullUps: string;
  pushUps: string;
  pistolSquatsLeft: string;
  pistolSquatsRight: string;
  /** The `m:ss` text of the run input, not a number. */
  runSeconds: string;
  notesMarkdown: string;
}

export type SnapshotFormParseResult =
  | { ok: true; value: SnapshotInput }
  | { ok: false; fields: Record<string, string> };

function asText(value: string): string {
  return typeof value === 'string' ? value : '';
}

function isBlank(value: string): boolean {
  return value.trim().length === 0;
}

/** Parses one optional metric field: blank is `null`, never a zero, never a guess. */
function parseOptionalField<T>(
  raw: string,
  key: string,
  parse: (input: string) => ParseResult<T>,
  fields: Record<string, string>,
): T | null {
  const text = asText(raw);
  if (isBlank(text)) return null;
  const result = parse(text);
  if (result.ok) return result.value;
  if (fields[key] === undefined) fields[key] = result.code;
  return null;
}

/**
 * Turns the raw strings of the interactive form into the parsed
 * {@link SnapshotInput} the API accepts.
 *
 * Blank and whitespace-only strings become `null` ("not tested"); `'0'` becomes
 * the number `0` (a tested zero); `'82.40'` becomes canonical `'82.4'`; the run
 * field's `m:ss` text becomes total seconds. Failures come back keyed by API
 * field name with the same stable codes the server would return.
 */
export function parseSnapshotFormValues(raw: SnapshotFormValues): SnapshotFormParseResult {
  const fields: Record<string, string> = {};

  const date = asText(raw.date).trim();
  if (!isValidDateString(date)) fields['date'] = 'date_invalid_format';

  const value: SnapshotInput = {
    date,
    weightKg: parseOptionalField(raw.weightKg, 'weightKg', (text) => weightKg.parse(text), fields),
    pullUps: parseOptionalField(raw.pullUps, 'pullUps', (text) => reps.parse(text), fields),
    pushUps: parseOptionalField(raw.pushUps, 'pushUps', (text) => reps.parse(text), fields),
    pistolSquatsLeft: parseOptionalField(
      raw.pistolSquatsLeft,
      'pistolSquatsLeft',
      (text) => reps.parse(text),
      fields,
    ),
    pistolSquatsRight: parseOptionalField(
      raw.pistolSquatsRight,
      'pistolSquatsRight',
      (text) => reps.parse(text),
      fields,
    ),
    runSeconds: parseOptionalField(
      raw.runSeconds,
      'runSeconds',
      (text) => runTime.parse(text),
      fields,
    ),
    // Markdown source is preserved verbatim for re-editing; only emptiness is normalised.
    notesMarkdown: isBlank(asText(raw.notesMarkdown)) ? null : asText(raw.notesMarkdown),
  };

  if (Object.keys(fields).length > 0) return { ok: false, fields };

  const result = snapshotInputSchema.safeParse(value);
  if (!result.success) return { ok: false, fields: issuesFromZodError(result.error) };
  return { ok: true, value: result.data };
}

/* ------------------------------------------------------------------ *
 * Project input (`functional/02` § Project setup)
 * ------------------------------------------------------------------ */

export const projectInputSchema: z.ZodType<ProjectInput> = z
  .object({
    name: z
      .string({
        required_error: 'project_name_required',
        invalid_type_error: 'project_name_required',
      })
      .trim()
      .min(1, { message: 'project_name_required' })
      .max(PROJECT_NAME_MAX_LENGTH, { message: 'project_name_too_long' }),
    startDate: dateField,
    durationDays: z
      .number({ required_error: 'duration_invalid', invalid_type_error: 'duration_invalid' })
      .int({ message: 'duration_invalid' })
      .min(1, { message: 'duration_invalid' })
      .max(DURATION_MAX_DAYS, { message: 'duration_invalid' }),
  })
  // Both fields can be individually valid and still describe a last day off the end of the
  // calendar — a start date late in year 9999 plus any duration. `projectRange` throws for such a
  // project, so it has to be a rejection here rather than a 500 later.
  .superRefine((value, ctx) => {
    // Zod still runs a refinement over a "dirty" object, so a field that already reported its own
    // problem must not also collect this one.
    if (!isValidDateString(value.startDate)) return;
    if (!Number.isInteger(value.durationDays)) return;
    if (value.durationDays < 1 || value.durationDays > DURATION_MAX_DAYS) return;
    if (isRepresentableProjectRange(value)) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['durationDays'],
      message: 'duration_invalid',
    });
  });

/* ------------------------------------------------------------------ *
 * Identity (`functional/02` § Registration and verification)
 * ------------------------------------------------------------------ */

/** 2–30 characters of `[A-Za-z0-9_-]`, first character alphanumeric. */
export const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/**
 * Usernames the public-profile namespace can never hand out.
 *
 * Public profiles live under `/u/:username`, so app routes and usernames are
 * already disjoint (`architecture/06-client-architecture.md` § Route table).
 * This list is the belt to that braces: every top-level client route segment,
 * API and asset path, and the operational names a future path may want stay
 * unclaimable, so no username can ever shadow one. Entries are lower case and
 * compared against {@link normalizeUsername}.
 */
export const RESERVED_USERNAMES: readonly string[] = [
  // API, media and asset paths
  'api',
  'assets',
  'auth',
  'icons',
  'photos',
  'public',
  'static',
  'media',
  'files',
  // Public-profile prefix
  'u',
  'user',
  'users',
  // Top-level client routes
  'docs',
  'sign-in',
  'signin',
  'sign-out',
  'signout',
  'create-account',
  'register',
  'verify-email',
  'forgot-password',
  'reset-password',
  'setup',
  'timeline',
  'snapshots',
  'snapshot',
  'compare',
  'charts',
  'settings',
  // Served files and operational endpoints
  'robots',
  'sw',
  'manifest',
  'health',
  'favicon',
  'index',
  'status',
  'metrics',
  // Product, support and role names
  'about',
  'help',
  'support',
  'admin',
  'administrator',
  'contact',
  'legal',
  'privacy',
  'terms',
  'security',
  'www',
  'mail',
  'email',
  'root',
  'system',
  'ravifi',
  'me',
  'new',
  'edit',
  'delete',
  'login',
  'logout',
  'account',
  'accounts',
  'profile',
  'project',
  'export',
  'import',
  'session',
];

const RESERVED_USERNAME_SET = new Set(RESERVED_USERNAMES);

/** Lower-cased form used for uniqueness, reservation checks and the public URL. */
export function normalizeUsername(username: string): string {
  return asText(username).trim().toLowerCase();
}

/** Lower-cased, trimmed form used for uniqueness and sign-in lookup. */
export function normalizeEmail(email: string): string {
  return asText(email).trim().toLowerCase();
}

export const usernameSchema = z
  .string({ required_error: 'username_invalid', invalid_type_error: 'username_invalid' })
  .trim()
  .min(USERNAME_MIN_LENGTH, { message: 'username_invalid' })
  .max(USERNAME_MAX_LENGTH, { message: 'username_invalid' })
  .regex(USERNAME_PATTERN, { message: 'username_invalid' })
  .refine((value) => !RESERVED_USERNAME_SET.has(normalizeUsername(value)), {
    message: 'username_reserved',
  });

export const emailSchema = z
  .string({ required_error: 'email_invalid', invalid_type_error: 'email_invalid' })
  .trim()
  .max(EMAIL_MAX_LENGTH, { message: 'email_too_long' })
  .email({ message: 'email_invalid' });

/** 10–200 characters, no composition rule (`architecture/10-security-and-privacy.md`). */
export const passwordSchema = z
  .string({ required_error: 'password_too_short', invalid_type_error: 'password_too_short' })
  .min(PASSWORD_MIN_LENGTH, { message: 'password_too_short' })
  .max(PASSWORD_MAX_LENGTH, { message: 'password_too_long' });

/**
 * Sign-in only requires *a* password: an existing password must never be
 * rejected by the current policy, and the sign-in form must not leak the
 * policy. A wrong password is `invalid_credentials`, not a validation issue.
 */
const secretSchema = z
  .string({ required_error: 'password_required', invalid_type_error: 'password_required' })
  .min(1, { message: 'password_required' });

const tokenSchema = z
  .string({ required_error: 'token_required', invalid_type_error: 'token_required' })
  .trim()
  .min(1, { message: 'token_required' });

export const registrationSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});

export const signInSchema = z.object({
  email: emailSchema,
  password: secretSchema,
});

export const emailVerificationSchema = z.object({ token: tokenSchema });

export const passwordResetRequestSchema = z.object({ email: emailSchema });

export const passwordResetConfirmSchema = z.object({
  token: tokenSchema,
  password: passwordSchema,
});

/**
 * The destructive account-deletion flow (`functional/02` § Account deletion):
 * recent authentication plus the exact username. Whether the confirmation
 * *matches* the signed-in account is a service check, not a shape check.
 */
export const accountDeletionSchema = z.object({
  password: secretSchema,
  usernameConfirmation: z
    .string({
      required_error: 'username_confirmation_required',
      invalid_type_error: 'username_confirmation_required',
    })
    .trim()
    .min(1, { message: 'username_confirmation_required' }),
});

/* ------------------------------------------------------------------ *
 * Push subscriptions (`functional/05-reminders.md`)
 * ------------------------------------------------------------------ */

/** Conservative IANA zone shape: `UTC`, `Europe/Madrid`, `America/Argentina/Salta`. */
const TIME_ZONE_PATTERN = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/;

const timeZoneSchema = z
  .string({ required_error: 'time_zone_invalid', invalid_type_error: 'time_zone_invalid' })
  .trim()
  .min(1, { message: 'time_zone_invalid' })
  .max(TIME_ZONE_MAX_LENGTH, { message: 'time_zone_invalid' })
  .regex(TIME_ZONE_PATTERN, { message: 'time_zone_invalid' });

const pushKeySchema = z
  .string({ required_error: 'push_key_invalid', invalid_type_error: 'push_key_invalid' })
  .trim()
  .min(1, { message: 'push_key_invalid' })
  .max(255, { message: 'push_key_invalid' });

/** The endpoint URL is the installation identity, so `PUT` can upsert on it. */
export const pushSubscriptionInputSchema = z.object({
  endpoint: z
    .string({ required_error: 'endpoint_invalid', invalid_type_error: 'endpoint_invalid' })
    .trim()
    .max(ENDPOINT_MAX_LENGTH, { message: 'endpoint_too_long' })
    .url({ message: 'endpoint_invalid' }),
  keys: z.object({ p256dh: pushKeySchema, auth: pushKeySchema }),
  timeZone: timeZoneSchema,
});

export const pushSubscriptionPatchSchema = z.object({
  enabled: z.boolean({ invalid_type_error: 'enabled_invalid' }).optional(),
  timeZone: timeZoneSchema.optional(),
});

/* ------------------------------------------------------------------ *
 * Import confirmation (`architecture/08-import-export-pipeline.md`)
 * ------------------------------------------------------------------ */

const CONFLICT_POLICY_VALUES = ['skip', 'replace'] as const satisfies readonly ConflictPolicy[];

export const importConfirmSchema = z.object({
  stagingId: z
    .string({ required_error: 'staging_id_required', invalid_type_error: 'staging_id_required' })
    .trim()
    .min(1, { message: 'staging_id_required' }),
  // `errorMap`, not `invalid_type_error`: an out-of-enum value raises
  // `invalid_enum_value`, which the shorthand params do not cover.
  conflictPolicy: z.enum(CONFLICT_POLICY_VALUES, {
    errorMap: () => ({ message: 'conflict_policy_invalid' }),
  }),
});
