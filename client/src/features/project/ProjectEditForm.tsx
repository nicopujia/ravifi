/**
 * The one project form in the product, used by `/setup` to create the active project and by
 * `/settings/project` to edit it (`functional/02-accounts-projects-and-data.md` § Project setup,
 * § Editing the active project).
 *
 * Two things make it worth sharing rather than writing twice:
 *
 * - **One validator.** The three fields are judged by `projectInputSchema` from `@ravifi/shared`,
 *   and its stable codes become sentences through `lib/messages.ts`. Nothing here decides what a
 *   valid project is.
 * - **One explanation of a range.** The live summary — Day 1, the last day, and the reminder
 *   milestones the duration implies — is computed with `projectRange`, `milestoneDays` and
 *   `dateForProjectDay`, so the dates a person is shown before saving are exactly the dates the
 *   server will compute afterwards.
 *
 * The rejection an edit can hit is a first-class state, not an error string: when existing
 * snapshots fall outside the proposed range the server answers `project_range_conflict` with the
 * blocking dates, and this form lists them (`functional/02` § Editing the active project).
 */

import { useId, useState } from 'react';
import type { FormEvent, ReactElement, ReactNode } from 'react';
import {
  dateForProjectDay,
  issuesFromZodError,
  milestoneDays,
  projectInputSchema,
  projectRange,
  type ProjectDto,
  type ProjectInput,
} from '@ravifi/shared';
import { Banner, Button, DateField, NumberField, TextInput } from '../../ui';
import { ApiError } from '../../lib/api';
import { formatCalendarDate } from '../../lib/format';
import { messageForApiError, messageForFieldCode } from '../../lib/messages';
import styles from './ProjectEditForm.module.css';

export interface ProjectFormValues {
  name: string;
  startDate: string;
  durationDays: string;
}

/** The raw strings the inputs start from. A new project starts empty; an edit starts stored. */
export function projectFormValues(project: ProjectDto | null): ProjectFormValues {
  if (project === null) return { name: '', startDate: '', durationDays: '' };
  return {
    name: project.name,
    startDate: project.startDate,
    durationDays: String(project.durationDays),
  };
}

type ParseResult =
  | { ok: true; value: ProjectInput }
  | { ok: false; fields: Record<string, string> };

/**
 * Browser inputs yield strings; `projectInputSchema` judges a `ProjectInput`. The only conversion
 * is the duration, and a blank or unreadable one becomes `NaN` so the schema — not this file —
 * decides that it is invalid.
 */
function parseProjectForm(values: ProjectFormValues): ParseResult {
  const durationRaw = values.durationDays.trim();
  const durationDays = durationRaw === '' ? Number.NaN : Number(durationRaw);
  const parsed = projectInputSchema.safeParse({
    name: values.name,
    startDate: values.startDate.trim(),
    durationDays,
  });
  if (!parsed.success) return { ok: false, fields: issuesFromZodError(parsed.error) };
  return { ok: true, value: parsed.data };
}

/** `details.blockingDates` of a `project_range_conflict`, defended against a surprising shape. */
function blockingDatesOf(error: ApiError): string[] {
  const raw = error.details?.['blockingDates'];
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is string => typeof entry === 'string');
}

interface Milestone {
  day: number;
  date: string;
}

interface RangePreview {
  firstDate: string;
  lastDate: string;
  durationDays: number;
  milestoneCount: number;
  firstMilestone: Milestone | null;
  lastMilestone: Milestone | null;
}

/** The same three shared functions the server uses, so the preview cannot promise a different day. */
function previewFor(values: ProjectFormValues): RangePreview | null {
  const parsed = parseProjectForm(values);
  if (!parsed.ok) return null;
  const range = projectRange(parsed.value);
  const days = milestoneDays(parsed.value.durationDays);
  const first = days[0];
  const last = days[days.length - 1];
  return {
    firstDate: range.firstDate,
    lastDate: range.lastDate,
    durationDays: parsed.value.durationDays,
    milestoneCount: days.length,
    firstMilestone:
      first === undefined ? null : { day: first, date: dateForProjectDay(first, parsed.value) },
    lastMilestone:
      last === undefined ? null : { day: last, date: dateForProjectDay(last, parsed.value) },
  };
}

export interface ProjectEditFormProps {
  /** The stored project, or `null` when this form is creating the first one. */
  project: ProjectDto | null;
  submitLabel: string;
  /** Performs the write. Resolving means the server accepted it; throwing is rendered here. */
  onSubmit(input: ProjectInput): Promise<void>;
  /** What to say after a 2xx. Shown only after the promise resolved. */
  successMessage?: string;
  /** Rendered beside the submit control, e.g. a cancel link. */
  secondaryAction?: ReactNode;
  /** Blocks submission and says why, e.g. while the browser reports no connection. */
  disabledReason?: string;
}

export function ProjectEditForm({
  project,
  submitLabel,
  onSubmit,
  successMessage,
  secondaryAction,
  disabledReason,
}: ProjectEditFormProps): ReactElement {
  const fieldId = useId();
  const nameId = `${fieldId}-name`;
  const startId = `${fieldId}-start`;
  const durationId = `${fieldId}-duration`;

  const [values, setValues] = useState<ProjectFormValues>(() => projectFormValues(project));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [blockingDates, setBlockingDates] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const preview = previewFor(values);
  const blocked = disabledReason !== undefined && disabledReason.length > 0;

  function update(patch: Partial<ProjectFormValues>): void {
    setValues((current) => ({ ...current, ...patch }));
    setSaved(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (saving || blocked) return;

    setFormError(null);
    setBlockingDates(null);
    setSaved(false);

    const parsed = parseProjectForm(values);
    if (!parsed.ok) {
      setFieldErrors(parsed.fields);
      return;
    }
    setFieldErrors({});

    setSaving(true);
    try {
      await onSubmit(parsed.value);
      // The success state is derived from a resolved write and from nothing else.
      setSaved(true);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'project_range_conflict') {
        // The contract's fixed code list has no "this account already has a project" code, so
        // `POST /api/project` reports that with this code and an EMPTY `blockingDates`. Only the
        // rejection `functional/02` § Editing the active project describes — existing snapshots
        // outside the proposed range — names dates, so only that one gets the banner that names
        // them; anything else shows the sentence the server actually sent, rather than
        // "These 0 snapshots fall outside the range you asked for:" above an empty list.
        const dates = blockingDatesOf(error);
        if (dates.length > 0) setBlockingDates(dates);
        else setFormError(messageForApiError(error));
      } else if (error instanceof ApiError && error.fields) {
        setFieldErrors(error.fields);
        setFormError(messageForApiError(error));
      } else {
        setFormError(messageForApiError(error));
      }
    } finally {
      setSaving(false);
    }
  }

  function errorFor(field: keyof ProjectFormValues): string | undefined {
    const code = fieldErrors[field];
    return code === undefined ? undefined : messageForFieldCode(code);
  }

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      {blockingDates === null ? null : (
        <Banner kind="error" title="Existing snapshots block this range">
          <p>
            Ravifi never moves a snapshot&rsquo;s calendar date, so a project can only cover a range
            that already contains every snapshot. Nothing was changed.
          </p>
          <p>
            {blockingDates.length === 1
              ? 'This snapshot falls outside the range you asked for:'
              : `These ${String(blockingDates.length)} snapshots fall outside the range you asked for:`}
          </p>
          <ul className={styles.dates}>
            {blockingDates.map((date) => (
              <li className={styles.date} key={date}>
                {formatCalendarDate(date)}
              </li>
            ))}
          </ul>
          <p>Widen the range to include them, or delete those snapshots first.</p>
        </Banner>
      )}

      {formError === null ? null : <Banner kind="error">{formError}</Banner>}

      {saved && successMessage !== undefined ? (
        <Banner kind="success">{successMessage}</Banner>
      ) : null}

      <TextInput
        id={nameId}
        label="Project name"
        value={values.name}
        onChange={(next) => {
          update({ name: next });
        }}
        required
        maxLength={80}
        autoComplete="off"
        error={errorFor('name')}
        hint="Up to 80 characters. Only you and, if you make your profile public, anyone with your link will see it."
      />

      <DateField
        id={startId}
        label="Start date"
        value={values.startDate}
        onChange={(next) => {
          update({ startDate: next });
        }}
        required
        error={errorFor('startDate')}
        hint="Day 1 of the project. Snapshots keep their own calendar dates whatever this becomes."
      />

      <NumberField
        id={durationId}
        label="Duration"
        mode="integer"
        suffix="days"
        value={values.durationDays}
        onChange={(next) => {
          update({ durationDays: next });
        }}
        required
        error={errorFor('durationDays')}
        hint="A whole number of days, counting Day 1. A 1000-day project runs from Day 1 to Day 1000."
      />

      {preview === null ? null : (
        <div className={styles.preview}>
          <p className={styles.previewTitle}>With these values</p>
          <ul className={styles.previewList}>
            <li>
              Day 1 is {formatCalendarDate(preview.firstDate)}, and Day{' '}
              {String(preview.durationDays)} is {formatCalendarDate(preview.lastDate)}.
            </li>
            <li>
              {preview.firstMilestone === null || preview.lastMilestone === null
                ? 'A project shorter than 50 days has no measurement-day reminders.'
                : `${String(preview.milestoneCount)} measurement-day reminders, from Day ${String(
                    preview.firstMilestone.day,
                  )} on ${formatCalendarDate(preview.firstMilestone.date)} to Day ${String(
                    preview.lastMilestone.day,
                  )} on ${formatCalendarDate(preview.lastMilestone.date)}.`}
            </li>
          </ul>
        </div>
      )}

      {blocked ? <Banner kind="offline">{disabledReason}</Banner> : null}

      <div className={styles.actions}>
        <Button type="submit" variant="primary" loading={saving} disabled={blocked}>
          {submitLabel}
        </Button>
        {secondaryAction}
      </div>
    </form>
  );
}

export default ProjectEditForm;
