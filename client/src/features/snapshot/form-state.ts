/**
 * The pure part of the snapshot form (`functional/03-snapshots.md` § Snapshot fields and blank
 * semantics, § Date behavior and uniqueness).
 *
 * Everything here is a value transformation with no React and no I/O, so the rules that are easy
 * to get wrong — what "blank" means, which date a new snapshot opens on, when a form counts as
 * changed — are readable in one place and testable without a DOM.
 *
 * String-to-`SnapshotInput` conversion is deliberately absent: `parseSnapshotFormValues` in
 * `@ravifi/shared` is the only converter in the product, and a second one here is exactly the
 * divergence the shared workspace exists to prevent.
 */

import {
  compareDates,
  formatDateString,
  isValidDateString,
  isWithinProject,
  reps,
  runTime,
  type DateString,
  type ProjectDto,
  type SnapshotDto,
  type SnapshotFormValues,
  type SnapshotInput,
} from '@ravifi/shared';

/** The multipart part names of `POST|PATCH /api/snapshots` (`architecture/04-api-contract.md`). */
const PAYLOAD_PART = 'payload';
const PHOTO_PART = 'photo';

/** The upload filename. The server names the stored file itself; this is only the part's label. */
const PHOTO_FILE_NAME = 'photo.jpg';

/** Every field of the form, in the fixed order the form renders them. */
export const FIELD_KEYS = [
  'date',
  'weightKg',
  'pullUps',
  'pushUps',
  'pistolSquatsLeft',
  'pistolSquatsRight',
  'runSeconds',
  'notesMarkdown',
] as const satisfies readonly (keyof SnapshotFormValues)[];

export type FieldKey = (typeof FIELD_KEYS)[number];

/** A form with nothing entered: every metric blank, which means "not tested", never zero. */
export const BLANK_FORM_VALUES: SnapshotFormValues = {
  date: '',
  weightKg: '',
  pullUps: '',
  pushUps: '',
  pistolSquatsLeft: '',
  pistolSquatsRight: '',
  runSeconds: '',
  notesMarkdown: '',
};

/**
 * Today as a calendar date in the viewer's own time zone.
 *
 * `@ravifi/shared` is pure and has no clock on purpose, so reading "now" is the client's job; the
 * *formatting* still goes through the shared calendar so the string shape cannot drift.
 */
export function todayLocalDate(now: Date = new Date()): DateString {
  return formatDateString({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

/**
 * The date a new snapshot opens on: today when today is inside the project, otherwise the nearest
 * project day — Day 1 before it starts, the last day after it ends
 * (`functional/03` § Date behavior and uniqueness).
 */
export function initialSnapshotDate(project: ProjectDto, today: DateString): DateString {
  if (compareDates(today, project.firstDate) < 0) return project.firstDate;
  if (compareDates(today, project.lastDate) > 0) return project.lastDate;
  return today;
}

/**
 * The date a `/snapshots/new?date=` deep link asks for, or `null`.
 *
 * Every milestone push carries `?date=<milestone>` (`architecture/09` § Notification payload)
 * because `functional/05` § Snapshot-independent ritual requires activating the notification to
 * open Ravifi at *the milestone date's* snapshot flow — not at whatever day it happens to be when
 * the notification is finally tapped, which can be hours or days later. A link that is malformed
 * or points outside the project is ignored rather than trusted: it is a URL, so anyone can type
 * one.
 */
export function deepLinkSnapshotDate(project: ProjectDto, raw: string | null): DateString | null {
  if (raw === null || !isValidDateString(raw)) return null;
  return isWithinProject(raw, project) ? raw : null;
}

/** A stored snapshot as the raw strings the inputs hold. `null` is blank, and `0` is `'0'`. */
export function formValuesForSnapshot(snapshot: SnapshotDto): SnapshotFormValues {
  return {
    date: snapshot.date,
    weightKg: snapshot.weightKg ?? '',
    pullUps: snapshot.pullUps === null ? '' : reps.serialize(snapshot.pullUps),
    pushUps: snapshot.pushUps === null ? '' : reps.serialize(snapshot.pushUps),
    pistolSquatsLeft:
      snapshot.pistolSquatsLeft === null ? '' : reps.serialize(snapshot.pistolSquatsLeft),
    pistolSquatsRight:
      snapshot.pistolSquatsRight === null ? '' : reps.serialize(snapshot.pistolSquatsRight),
    runSeconds: snapshot.runSeconds === null ? '' : runTime.serialize(snapshot.runSeconds),
    notesMarkdown: snapshot.notesMarkdown ?? '',
  };
}

/** A new snapshot's starting values: a date, and nothing else claimed. */
export function formValuesForNewSnapshot(date: DateString): SnapshotFormValues {
  return { ...BLANK_FORM_VALUES, date };
}

/** Field-by-field comparison against the pristine copy — the text half of "is this form dirty". */
export function valuesEqual(a: SnapshotFormValues, b: SnapshotFormValues): boolean {
  return FIELD_KEYS.every((key) => a[key] === b[key]);
}

/** The snapshot occupying a calendar date, if any. Dates are unique within a project. */
export function snapshotForDate(
  snapshots: readonly SnapshotDto[],
  date: DateString,
): SnapshotDto | null {
  return snapshots.find((snapshot) => snapshot.date === date) ?? null;
}

/**
 * The snapshot that blocks saving `date`, or `null`.
 *
 * The snapshot being edited never blocks itself: keeping its own date is not a conflict
 * (`functional/03` § Date behavior and uniqueness).
 */
export function conflictingSnapshot(
  snapshots: readonly SnapshotDto[],
  date: DateString,
  editingId: string | null,
): SnapshotDto | null {
  const occupant = snapshotForDate(snapshots, date);
  if (occupant === null) return null;
  return occupant.id === editingId ? null : occupant;
}

/** The multipart body of a save: the JSON payload, plus the photo when one was chosen. */
export function buildSnapshotFormData(input: SnapshotInput, photo: Blob | null): FormData {
  const form = new FormData();
  form.append(PAYLOAD_PART, JSON.stringify(input));
  if (photo !== null) form.append(PHOTO_PART, photo, PHOTO_FILE_NAME);
  return form;
}
