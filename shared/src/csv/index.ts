/**
 * Version 1 of the portable CSV format.
 *
 * This module owns the **data** of the format and nothing else: the ordered
 * column descriptors, the row serializers, and the row codecs that turn a
 * header-keyed record into a typed row or a list of stable issue codes.
 *
 * It deliberately does not read or write CSV text (the server streams that
 * through `csv-parse`/`csv-stringify`), does not touch the filesystem, and does
 * not know about projects, ranges, duplicate dates, or photo payloads: those are
 * later stages of the pipeline in `architecture/08-import-export-pipeline.md`
 * § Validation stages.
 *
 * Export serialization, import header resolution, and the public documentation
 * table at `/docs/csv-format` are all generated from {@link V1_COLUMNS}; a
 * second hand-written list of column names anywhere else is a defect
 * (`functional/07-import-export.md` § Version 1 CSV schema,
 * `architecture/03-shared-domain-core.md` § csv/).
 */

import {
  isRepresentableProjectRange,
  isValidDateString,
  type DateString,
} from '../calendar/index.js';
import { reps, runTime, weightKg, type Codec } from '../metrics/index.js';

/** The only schema version Ravifi accepts. A breaking change gets a new value, never new v1 rules. */
export const FORMAT_VERSION = '1';

/** The two kinds of row a Version 1 file may contain. */
export type CsvRecordType = 'project' | 'snapshot';

/**
 * One column of the format, in export order.
 *
 * `appliesTo` names the record type that carries data in this column;
 * `requirement` is that column's requirement **for that record type**. A column
 * is always blank on the other record type, which is what
 * `project_columns_not_blank` / `snapshot_columns_not_blank` enforce.
 */
export interface ColumnDescriptor {
  name: string;
  appliesTo: 'project' | 'snapshot' | 'both';
  requirement: 'required' | 'optional' | 'blank';
  description: string;
  serialization: string;
}

/** Internal, typo-proof handles for the fourteen column names. */
const COLUMN = {
  formatVersion: 'format_version',
  recordType: 'record_type',
  projectName: 'project_name',
  projectStartDate: 'project_start_date',
  projectDurationDays: 'project_duration_days',
  snapshotDate: 'snapshot_date',
  weightKg: 'weight_kg',
  pullUps: 'pull_ups',
  pushUps: 'push_ups',
  pistolSquatsLeft: 'pistol_squats_left',
  pistolSquatsRight: 'pistol_squats_right',
  runTime: 'run_1km_time',
  notesMarkdown: 'notes_markdown',
  photoFile: 'photo_file',
} as const;

/**
 * The fourteen Version 1 columns in export order, with the user-facing copy the
 * public format page renders directly. Every sentence here is product copy: it
 * must keep matching `functional/07-import-export.md`.
 */
export const V1_COLUMNS: readonly ColumnDescriptor[] = [
  {
    name: COLUMN.formatVersion,
    appliesTo: 'both',
    requirement: 'required',
    description:
      'Schema version of the file. Version 1 is the only version Ravifi accepts; a future incompatible schema will use a new version rather than change these rules.',
    serialization: 'The literal value 1, on the project row and on every snapshot row.',
  },
  {
    name: COLUMN.recordType,
    appliesTo: 'both',
    requirement: 'required',
    description:
      'Marks the row as the single project row or as one snapshot row. Any other value makes the row invalid.',
    serialization: 'Either project or snapshot.',
  },
  {
    name: COLUMN.projectName,
    appliesTo: 'project',
    requirement: 'required',
    description:
      'Name of the project the file describes. Required on the project row, blank on every snapshot row.',
    serialization:
      'Free text, quoted like any other CSV value when it contains a comma, a double quote, or a line break. Surrounding spaces are ignored.',
  },
  {
    name: COLUMN.projectStartDate,
    appliesTo: 'project',
    requirement: 'required',
    description:
      'Day 1 of the project. Together with the duration it fixes the inclusive range that every snapshot date must fall inside.',
    serialization: 'Calendar date as YYYY-MM-DD, for example 2026-08-24.',
  },
  {
    name: COLUMN.projectDurationDays,
    appliesTo: 'project',
    requirement: 'required',
    description:
      'Number of days in the project. The last project date is the start date plus the duration minus one day.',
    serialization: 'Positive whole number in base-10 digits with no decimal part, for example 1000.',
  },
  {
    name: COLUMN.snapshotDate,
    appliesTo: 'snapshot',
    requirement: 'required',
    description:
      'Calendar date of the snapshot. Required on every snapshot row, blank on the project row. It must fall inside the project range, and no two rows may share a date.',
    serialization: 'Calendar date as YYYY-MM-DD, for example 2026-09-12.',
  },
  {
    name: COLUMN.weightKg,
    appliesTo: 'snapshot',
    requirement: 'optional',
    description:
      'Body weight in kilograms. Leave the field empty when weight was not tested that day.',
    serialization:
      'Ordinary decimal number greater than zero, using a period as the decimal separator, with no thousands separator and no exponent, for example 82.4 or 7.25.',
  },
  {
    name: COLUMN.pullUps,
    appliesTo: 'snapshot',
    requirement: 'optional',
    description:
      'Pull-ups performed. Leave the field empty when the exercise was not tested; a tested zero is written as 0 and is never blank.',
    serialization: 'Whole number of zero or more, for example 0 or 12.',
  },
  {
    name: COLUMN.pushUps,
    appliesTo: 'snapshot',
    requirement: 'optional',
    description:
      'Push-ups performed. Leave the field empty when the exercise was not tested; a tested zero is written as 0 and is never blank.',
    serialization: 'Whole number of zero or more, for example 0 or 45.',
  },
  {
    name: COLUMN.pistolSquatsLeft,
    appliesTo: 'snapshot',
    requirement: 'optional',
    description:
      'Pistol squats on the left leg. Leave the field empty when the leg was not tested; a tested zero is written as 0 and is never blank.',
    serialization: 'Whole number of zero or more, for example 0 or 6.',
  },
  {
    name: COLUMN.pistolSquatsRight,
    appliesTo: 'snapshot',
    requirement: 'optional',
    description:
      'Pistol squats on the right leg. Leave the field empty when the leg was not tested; a tested zero is written as 0 and is never blank.',
    serialization: 'Whole number of zero or more, for example 0 or 5.',
  },
  {
    name: COLUMN.runTime,
    appliesTo: 'snapshot',
    requirement: 'optional',
    description: 'Result of the 1 km time trial. Leave the field empty when the run was not tested.',
    serialization:
      'Duration as m:ss with one or more minute digits, a colon, and exactly two second digits from 00 through 59, for example 4:30 or 12:05. The time must be greater than zero, so 0:00 is not valid.',
  },
  {
    name: COLUMN.notesMarkdown,
    appliesTo: 'snapshot',
    requirement: 'optional',
    description:
      'Notes for the snapshot, kept as Markdown source rather than rendered text, so an exported file re-imports with the writing intact. Leave the field empty when there are no notes.',
    serialization:
      'Markdown source with normal CSV quoting: a value containing a comma, a double quote, or a line break is wrapped in double quotes and its inner double quotes are doubled.',
  },
  {
    name: COLUMN.photoFile,
    appliesTo: 'snapshot',
    requirement: 'optional',
    description:
      'Reference to the snapshot photo inside the ZIP archive. Leave the field empty for a photo-less snapshot: import accepts it and never invents a placeholder image. In a bare CSV with no archive around it, this column must be empty on every row.',
    serialization:
      'Archive-relative path of the form photos/YYYY-MM-DD.jpg naming the snapshot date, for example photos/2026-09-12.jpg. Absolute paths and parent-directory segments are rejected.',
  },
];

/** The fourteen column names in export order. */
export const V1_COLUMN_NAMES: readonly string[] = V1_COLUMNS.map((column) => column.name);

const PROJECT_ONLY_COLUMNS: readonly ColumnDescriptor[] = V1_COLUMNS.filter(
  (column) => column.appliesTo === 'project',
);

const SNAPSHOT_ONLY_COLUMNS: readonly ColumnDescriptor[] = V1_COLUMNS.filter(
  (column) => column.appliesTo === 'snapshot',
);

/**
 * Column name -> the API field name the issue is reported against, so a row
 * issue and a form issue for the same value carry the same `field`
 * (`architecture/04-api-contract.md` § Error envelope).
 */
const FIELD_BY_COLUMN: Record<string, string> = {
  [COLUMN.formatVersion]: 'formatVersion',
  [COLUMN.recordType]: 'recordType',
  [COLUMN.projectName]: 'name',
  [COLUMN.projectStartDate]: 'startDate',
  [COLUMN.projectDurationDays]: 'durationDays',
  [COLUMN.snapshotDate]: 'date',
  [COLUMN.weightKg]: 'weightKg',
  [COLUMN.pullUps]: 'pullUps',
  [COLUMN.pushUps]: 'pushUps',
  [COLUMN.pistolSquatsLeft]: 'pistolSquatsLeft',
  [COLUMN.pistolSquatsRight]: 'pistolSquatsRight',
  [COLUMN.runTime]: 'runSeconds',
  [COLUMN.notesMarkdown]: 'notesMarkdown',
  [COLUMN.photoFile]: 'photoFile',
};

function fieldFor(column: string): string {
  return FIELD_BY_COLUMN[column] ?? column;
}

/* ------------------------------------------------------------------ *
 * Row shapes
 * ------------------------------------------------------------------ */

/** The single project row of a file. */
export interface CsvProjectRow {
  projectName: string;
  startDate: DateString;
  durationDays: number;
}

/** One snapshot row. `null` is "not tested"; a tested zero is the number `0`. */
export interface CsvSnapshotRow {
  date: DateString;
  weightKg: string | null;
  pullUps: number | null;
  pushUps: number | null;
  pistolSquatsLeft: number | null;
  pistolSquatsRight: number | null;
  runSeconds: number | null;
  notesMarkdown: string | null;
  photoFile: string | null;
}

/** A stable issue code, optionally attributed to an API field name. */
export type RowIssue = { field?: string; code: string };

export type RowParseResult<T> = { ok: true; value: T } | { ok: false; issues: RowIssue[] };

/* ------------------------------------------------------------------ *
 * Serialization (export)
 * ------------------------------------------------------------------ */

/** A record carrying all fourteen keys, every one blank. */
function blankRecord(): Record<string, string> {
  const record: Record<string, string> = {};
  for (const column of V1_COLUMNS) record[column.name] = '';
  return record;
}

function readField(record: Record<string, string>, column: string): string {
  return record[column] ?? '';
}

/** Serializes the project row. Columns that belong to snapshot rows stay blank. */
export function serializeProjectRow(row: CsvProjectRow): Record<string, string> {
  const record = blankRecord();
  record[COLUMN.formatVersion] = FORMAT_VERSION;
  record[COLUMN.recordType] = 'project';
  record[COLUMN.projectName] = row.projectName;
  record[COLUMN.projectStartDate] = row.startDate;
  record[COLUMN.projectDurationDays] = String(row.durationDays);
  return record;
}

/**
 * Serializes one snapshot row. A `null` metric, note, or photo becomes an empty
 * field; a tested rep zero becomes `'0'`
 * (`functional/07-import-export.md` § Serialization rules).
 */
export function serializeSnapshotRow(row: CsvSnapshotRow): Record<string, string> {
  const record = blankRecord();
  record[COLUMN.formatVersion] = FORMAT_VERSION;
  record[COLUMN.recordType] = 'snapshot';
  record[COLUMN.snapshotDate] = row.date;
  record[COLUMN.weightKg] = row.weightKg === null ? '' : weightKg.serialize(row.weightKg);
  record[COLUMN.pullUps] = row.pullUps === null ? '' : reps.serialize(row.pullUps);
  record[COLUMN.pushUps] = row.pushUps === null ? '' : reps.serialize(row.pushUps);
  record[COLUMN.pistolSquatsLeft] =
    row.pistolSquatsLeft === null ? '' : reps.serialize(row.pistolSquatsLeft);
  record[COLUMN.pistolSquatsRight] =
    row.pistolSquatsRight === null ? '' : reps.serialize(row.pistolSquatsRight);
  record[COLUMN.runTime] = row.runSeconds === null ? '' : runTime.serialize(row.runSeconds);
  record[COLUMN.notesMarkdown] = row.notesMarkdown ?? '';
  record[COLUMN.photoFile] = row.photoFile ?? '';
  return record;
}

/** The archive path an exported photo takes: `photos/YYYY-MM-DD.jpg`. */
export function photoPathForDate(date: DateString): string {
  if (!isValidDateString(date)) throw new RangeError(`Invalid date string: ${String(date)}`);
  return `photos/${date}.jpg`;
}

/* ------------------------------------------------------------------ *
 * Header resolution (import stage 3)
 * ------------------------------------------------------------------ */

/**
 * Checks that every Version 1 column appears exactly once.
 *
 * Order is free and unknown extra columns are ignored, but matching is exact:
 * decoding concerns such as a byte-order mark or stray padding belong to the
 * decode stage, and silently accepting `' weight_kg'` would drop that column's
 * values instead of reporting them. A missing column is reported before a
 * duplicated one, because nothing can be resolved without it.
 */
export function resolveHeaders(
  headers: string[],
): { ok: true } | { ok: false; code: string; details: string[] } {
  const counts = new Map<string, number>();
  for (const header of headers) counts.set(header, (counts.get(header) ?? 0) + 1);

  const missing: string[] = [];
  const duplicated: string[] = [];
  for (const name of V1_COLUMN_NAMES) {
    const count = counts.get(name) ?? 0;
    if (count === 0) missing.push(name);
    else if (count > 1) duplicated.push(name);
  }

  if (missing.length > 0) return { ok: false, code: 'headers_missing', details: missing };
  if (duplicated.length > 0) return { ok: false, code: 'headers_duplicated', details: duplicated };
  return { ok: true };
}

/* ------------------------------------------------------------------ *
 * Row parsing (import stages 4 and 5)
 * ------------------------------------------------------------------ */

/** The record's `record_type`, or `null` for a value the format does not define. */
export function detectRecordType(record: Record<string, string>): CsvRecordType | null {
  const value = readField(record, COLUMN.recordType).trim();
  if (value === 'project') return 'project';
  if (value === 'snapshot') return 'snapshot';
  return null;
}

function checkFormatVersion(record: Record<string, string>, issues: RowIssue[]): void {
  if (readField(record, COLUMN.formatVersion).trim() !== FORMAT_VERSION) {
    issues.push({ field: fieldFor(COLUMN.formatVersion), code: 'format_version_unsupported' });
  }
}

function checkRecordType(
  record: Record<string, string>,
  expected: CsvRecordType,
  issues: RowIssue[],
): void {
  if (detectRecordType(record) !== expected) {
    issues.push({ field: fieldFor(COLUMN.recordType), code: 'record_type_unknown' });
  }
}

/** Reports one issue per column that carries a value it must not carry. */
function checkBlank(
  record: Record<string, string>,
  columns: readonly ColumnDescriptor[],
  code: string,
  issues: RowIssue[],
): void {
  for (const column of columns) {
    if (readField(record, column.name).trim() !== '') {
      issues.push({ field: fieldFor(column.name), code });
    }
  }
}

/** Parses an optional metric column: blank stays `null`, a bad value adds its `FieldIssueCode`. */
function parseOptionalMetric<T>(
  record: Record<string, string>,
  column: string,
  codec: Codec<T>,
  issues: RowIssue[],
): T | null {
  const raw = readField(record, column).trim();
  if (raw === '') return null;
  const result = codec.parse(raw);
  if (!result.ok) {
    issues.push({ field: fieldFor(column), code: result.code });
    return null;
  }
  return result.value;
}

const DURATION_PATTERN = /^\d+$/;

/**
 * Validates the single project row. Every issue in the row is collected, never
 * just the first, so the preview can explain the whole row at once
 * (`functional/07-import-export.md` § Project-row validation).
 */
export function parseProjectRow(record: Record<string, string>): RowParseResult<CsvProjectRow> {
  const issues: RowIssue[] = [];
  checkFormatVersion(record, issues);
  checkRecordType(record, 'project', issues);

  const projectName = readField(record, COLUMN.projectName).trim();
  if (projectName === '') {
    issues.push({ field: fieldFor(COLUMN.projectName), code: 'project_name_required' });
  }

  const startDate = readField(record, COLUMN.projectStartDate).trim();
  if (!isValidDateString(startDate)) {
    issues.push({ field: fieldFor(COLUMN.projectStartDate), code: 'project_start_date_invalid' });
  }

  const durationText = readField(record, COLUMN.projectDurationDays).trim();
  const durationDays = Number(durationText);
  if (
    !DURATION_PATTERN.test(durationText) ||
    !Number.isSafeInteger(durationDays) ||
    durationDays < 1
  ) {
    issues.push({
      field: fieldFor(COLUMN.projectDurationDays),
      code: 'project_duration_invalid',
    });
  }

  // A duration can be a positive whole number and still describe a project whose last day is off
  // the end of the calendar. `functional/07` § Project-row validation makes an invalid project row
  // a file-level error, so it is rejected here rather than crashing the preview when the range is
  // computed.
  if (issues.length === 0 && !isRepresentableProjectRange({ startDate, durationDays })) {
    issues.push({
      field: fieldFor(COLUMN.projectDurationDays),
      code: 'project_duration_invalid',
    });
  }

  checkBlank(record, SNAPSHOT_ONLY_COLUMNS, 'snapshot_columns_not_blank', issues);

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: { projectName, startDate, durationDays } };
}

/**
 * Validates one snapshot row's field syntax and blankness rules.
 *
 * It deliberately does **not** check the project range, duplicate dates, or the
 * photo payload: those need the whole file and the active project, and belong to
 * stages 6, 7 and 8 of the pipeline. Every issue in the row is collected
 * (`functional/07-import-export.md` § Snapshot-row validation).
 */
export function parseSnapshotRow(record: Record<string, string>): RowParseResult<CsvSnapshotRow> {
  const issues: RowIssue[] = [];
  checkFormatVersion(record, issues);
  checkRecordType(record, 'snapshot', issues);
  checkBlank(record, PROJECT_ONLY_COLUMNS, 'project_columns_not_blank', issues);

  const date = readField(record, COLUMN.snapshotDate).trim();
  if (!isValidDateString(date)) {
    issues.push({ field: fieldFor(COLUMN.snapshotDate), code: 'snapshot_date_invalid' });
  }

  const weight = parseOptionalMetric(record, COLUMN.weightKg, weightKg, issues);
  const pullUps = parseOptionalMetric(record, COLUMN.pullUps, reps, issues);
  const pushUps = parseOptionalMetric(record, COLUMN.pushUps, reps, issues);
  const pistolSquatsLeft = parseOptionalMetric(record, COLUMN.pistolSquatsLeft, reps, issues);
  const pistolSquatsRight = parseOptionalMetric(record, COLUMN.pistolSquatsRight, reps, issues);
  const runSeconds = parseOptionalMetric(record, COLUMN.runTime, runTime, issues);

  // Notes keep their Markdown source verbatim: no trimming, newlines included.
  const notes = readField(record, COLUMN.notesMarkdown);
  const photo = readField(record, COLUMN.photoFile).trim();

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      date,
      weightKg: weight,
      pullUps,
      pushUps,
      pistolSquatsLeft,
      pistolSquatsRight,
      runSeconds,
      notesMarkdown: notes === '' ? null : notes,
      photoFile: photo === '' ? null : photo,
    },
  };
}
