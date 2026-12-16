/**
 * The snapshot form — one component for creating and for editing
 * (`functional/03-snapshots.md`, nearly all of it).
 *
 * What this file is responsible for, and where each rule comes from:
 *
 * - **Fixed field order**: photo, date, weight, pull-ups, strict push-ups, pistol left, pistol
 *   right, 1 km time, notes (§ Snapshot fields and blank semantics).
 * - **Blank is "not tested"**: every metric is a raw string held exactly as typed, and the ONLY
 *   converter is `parseSnapshotFormValues` from `@ravifi/shared`, which maps blank to `null` and
 *   `'0'` to a tested zero. There is no second parser here, and no coercion between the two.
 * - **A photo is required for any interactive save** (§ Photo selection and processing), which
 *   includes editing a photo-less imported snapshot: it stays viewable and deletable, and the form
 *   says plainly that a photo must be added before it can be saved.
 * - **One snapshot per date** (§ Date behavior and uniqueness): an occupied date is never a
 *   duplicate and never an overwrite. The occupant is identified and offered for editing, and
 *   leaving a dirty form to open it goes through the unsaved-changes warning.
 * - **Explicit save** (§ Explicit save and unsaved changes): no autosave, no optimistic update.
 *   Success is derived from the 2xx response alone; a failure — including a lost connection —
 *   leaves every entered value in place and the form dirty so the person can retry.
 *
 * Every message shown for a rejected value is a stable code rendered by `lib/messages.ts`, whether
 * the code came from the shared parser here or from the server's `fields` envelope.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import {
  isValidDateString,
  isWithinProject,
  parseSnapshotFormValues,
  type DateString,
  type ProjectDto,
  type SnapshotDto,
  type SnapshotFormValues,
  type SnapshotInput,
  type SnapshotResponse,
} from '@ravifi/shared';
import {
  Banner,
  Button,
  ConfirmDialog,
  DateField,
  NumberField,
  TextArea,
  TimeField,
} from '../../ui';
import { ApiError, api } from '../../lib/api';
import { useConnectivity } from '../../lib/connectivity';
import { useDirtyGuard } from '../../lib/dirty-guard';
import {
  formatCalendarDate,
  formatCalendarDateLong,
  projectDayLabel,
  projectDayShort,
} from '../../lib/format';
import { messageForApiError, messageForFieldCode } from '../../lib/messages';
import { releaseSelectedPhoto, type SelectedPhoto } from '../../lib/photo';
import { useInvalidateProgress } from '../../lib/queries';
import { PhotoPicker } from './PhotoPicker';
import {
  buildSnapshotFormData,
  conflictingSnapshot,
  formValuesForNewSnapshot,
  formValuesForSnapshot,
  initialSnapshotDate,
  todayLocalDate,
  valuesEqual,
  type FieldKey,
} from './form-state';
import styles from './SnapshotForm.module.css';

/** The test standards, as unobtrusive help beside their own field (§ Test standards). */
const HINTS = {
  weight: 'Decimals are fine, such as 82.4.',
  pullUps: 'Chest to bar, from a dead hang, no kipping. Your maximum.',
  pushUps: 'Chest to floor, full lockout. Your maximum.',
  pistolLeft: 'Full depth, hamstring to calf. Your maximum.',
  pistolRight: 'The same standard on the right leg.',
  run: 'A time trial, not a training run. Minutes and seconds, such as 4:30.',
  notes: 'Optional. Markdown works: headings, lists, emphasis, quotes, code, and links.',
} as const;

/** Matches `notes_too_long` in the shared validator, so the limit is reached, never exceeded. */
const NOTES_MAX_LENGTH = 20000;

export interface SnapshotFormProps {
  project: ProjectDto;
  /** The whole cached list: it is what decides whether a date is already taken. */
  snapshots: SnapshotDto[];
  /** The snapshot being edited, or `null` when this is a new one. */
  existing: SnapshotDto | null;
  /** The part of the form this view was opened for, from the detail view's owner actions. */
  focus?: 'photo' | 'date' | null;
  /**
   * The date a new snapshot opens on when something other than the clock chose it — today's date
   * otherwise. A milestone reminder's deep link is the one caller (`functional/05`
   * § Snapshot-independent ritual).
   */
  initialDate?: DateString | null;
}

interface Exit {
  to: string;
  replace: boolean;
}

export function SnapshotForm({
  project,
  snapshots,
  existing,
  focus = null,
  initialDate = null,
}: SnapshotFormProps): ReactElement {
  const navigate = useNavigate();
  const invalidateProgress = useInvalidateProgress();
  const { online } = useConnectivity();
  const idPrefix = useId();

  /* -- values ----------------------------------------------------------------------------- */

  const [pristine] = useState<SnapshotFormValues>(() =>
    existing === null
      ? formValuesForNewSnapshot(initialSnapshotDate(project, initialDate ?? todayLocalDate()))
      : formValuesForSnapshot(existing),
  );
  const [values, setValues] = useState<SnapshotFormValues>(pristine);

  /* -- photo ------------------------------------------------------------------------------ */

  const [photo, setPhotoState] = useState<SelectedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  // The preview URL of a replaced selection is revoked as soon as it is replaced, and the last one
  // when the form unmounts; a ref carries it because unmount cleanup cannot read state.
  const photoRef = useRef<SelectedPhoto | null>(null);

  const setPhoto = useCallback((next: SelectedPhoto | null) => {
    const previous = photoRef.current;
    photoRef.current = next;
    setPhotoState(next);
    if (previous !== null) releaseSelectedPhoto(previous);
  }, []);

  useEffect(
    () => () => {
      if (photoRef.current !== null) releaseSelectedPhoto(photoRef.current);
      photoRef.current = null;
    },
    [],
  );

  /* -- errors and outcome ------------------------------------------------------------------ */

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [serverConflictDate, setServerConflictDate] = useState<string | null>(null);

  /* -- dirty state and leaving --------------------------------------------------------------- */

  // Once an exit is decided the form stops guarding: it has either saved, or the person has
  // already answered the discard question, and asking twice for one departure is a defect.
  const [exit, setExit] = useState<Exit | null>(null);
  const isDirty = exit === null && (photo !== null || !valuesEqual(values, pristine));
  const guard = useDirtyGuard(isDirty);

  useEffect(() => {
    if (exit !== null) navigate(exit.to, { replace: exit.replace });
  }, [exit, navigate]);

  const leaveAfterConfirming = useCallback(
    async (to: string): Promise<void> => {
      const discard = await guard.confirmDiscard();
      if (!discard) return;
      setExit({ to, replace: false });
    },
    [guard],
  );

  /* -- validation --------------------------------------------------------------------------- */

  const validate = useCallback((): { input: SnapshotInput | null; errors: Record<string, string> } => {
    const parsed = parseSnapshotFormValues(values);
    if (!parsed.ok) return { input: null, errors: { ...parsed.fields } };
    if (!isWithinProject(parsed.value.date, project)) {
      return { input: null, errors: { date: 'date_outside_project' } };
    }
    return { input: parsed.value, errors: {} };
  }, [values, project]);

  function fieldError(key: string): string | undefined {
    const code = fieldErrors[key];
    return code === undefined ? undefined : messageForFieldCode(code);
  }

  function setValue(key: FieldKey, next: string): void {
    setValues((current) => ({ ...current, [key]: next }));
    // Fixing a value clears its complaint; the next blur or save decides the new truth.
    setFieldErrors((current) => {
      if (current[key] === undefined) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    if (key === 'date') setServerConflictDate(null);
  }

  /** Leaving any field re-checks what has been entered, without inventing errors for blanks. */
  function handleFieldsBlur(): void {
    setFieldErrors(validate().errors);
  }

  /* -- conflicts ---------------------------------------------------------------------------- */

  const conflict = useMemo(
    () => conflictingSnapshot(snapshots, values.date, existing?.id ?? null),
    [snapshots, values.date, existing],
  );
  // A conflict the cached list did not know about (another device saved first) is reported by the
  // server; it means the same thing and is offered the same way out.
  const conflictDate =
    conflict?.date ?? (serverConflictDate === values.date ? serverConflictDate : null);

  /* -- saving -------------------------------------------------------------------------------- */

  const save = useMutation({
    mutationFn: (form: FormData): Promise<SnapshotResponse> =>
      existing === null
        ? api.postForm<SnapshotResponse>('/api/snapshots', form)
        : api.patchForm<SnapshotResponse>(
            `/api/snapshots/${encodeURIComponent(existing.id)}`,
            form,
          ),
    onSuccess: async (response) => {
      // The one place a success state is created, and only from a 2xx body.
      await invalidateProgress();
      setExit({ to: `/snapshots/${response.snapshot.date}`, replace: true });
    },
    onError: (error: unknown) => {
      setSubmitError(error);
      if (!(error instanceof ApiError)) return;

      const fields = error.fields;
      if (fields !== undefined) setFieldErrors((current) => ({ ...current, ...fields }));
      if (error.code === 'photo_required' || error.code === 'photo_unprocessable') {
        setPhotoError(messageForApiError(error));
      }
      if (error.code === 'snapshot_date_conflict') {
        const date = error.details?.['date'];
        if (typeof date === 'string') setServerConflictDate(date);
      }
    },
  });

  const hasPhoto = photo !== null || (existing?.photo ?? null) !== null;

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setSubmitError(null);

    const { input, errors } = validate();
    setFieldErrors(errors);
    setPhotoError(hasPhoto ? null : messageForFieldCode('photo_required'));

    // A taken date is answered by the conflict notice below, never by a duplicate or an overwrite.
    if (input === null || !hasPhoto || conflictDate !== null) return;

    save.mutate(buildSnapshotFormData(input, photo === null ? null : photo.blob));
  }

  /* -- copy ---------------------------------------------------------------------------------- */

  const dateLabel = isValidDateString(values.date)
    ? `${projectDayShort(values.date, project)}, ${formatCalendarDateLong(values.date)}`
    : 'this snapshot';

  const dateHint = isValidDateString(values.date)
    ? isWithinProject(values.date, project)
      ? `${projectDayLabel(values.date, project)} · ${formatCalendarDateLong(values.date)}`
      : `Your project runs from ${formatCalendarDate(project.firstDate)} to ${formatCalendarDate(project.lastDate)}.`
    : `Choose a date between ${formatCalendarDate(project.firstDate)} and ${formatCalendarDate(project.lastDate)}.`;

  const cancelTarget = existing === null ? '/timeline' : `/snapshots/${existing.date}`;
  const showSubmitError =
    submitError !== null &&
    !(submitError instanceof ApiError && submitError.code === 'snapshot_date_conflict');

  const id = (key: string): string => `${idPrefix}-${key}`;

  return (
    <>
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {online ? null : (
          <Banner kind="offline" title="Saving is unavailable right now">
            <p>
              Ravifi cannot reach the server, so nothing can be saved yet. Everything you have
              entered stays in this form; save again once you are back online.
            </p>
          </Banner>
        )}

        {existing !== null && existing.photo === null && photo === null ? (
          <Banner kind="warning" title="This snapshot has no photo">
            <p>
              It was created by an import, which is the only way a snapshot can exist without a
              photo. You can view and delete it as it is, but this edit cannot be saved until you
              add a photo.
            </p>
          </Banner>
        ) : null}

        {showSubmitError ? (
          <Banner kind="error" title="This snapshot was not saved">
            <p>{messageForApiError(submitError)}</p>
            <p>Everything you entered is still here. Try saving again.</p>
          </Banner>
        ) : null}

        <div className={styles.photo}>
          <PhotoPicker
            idPrefix={idPrefix}
            existing={existing?.photo ?? null}
            selected={photo}
            onSelected={setPhoto}
            onCleared={() => {
              setPhoto(null);
            }}
            error={photoError ?? undefined}
            onError={setPhotoError}
            disabled={save.isPending}
            dateLabel={dateLabel}
            autoFocus={focus === 'photo'}
          />
        </div>

        {/* One focusout listener for the whole entry area: leaving a field re-checks it without
            the kit's inputs having to carry a blur prop each. */}
        <div className={styles.fields} onBlur={handleFieldsBlur}>
          <DateField
            id={id('date')}
            label="Snapshot date"
            required
            value={values.date}
            onChange={(next) => {
              setValue('date', next);
            }}
            min={project.firstDate}
            max={project.lastDate}
            hint={dateHint}
            error={fieldError('date')}
            disabled={save.isPending}
            autoFocus={focus === 'date'}
          />

          {conflictDate === null ? null : (
            <Banner
              kind="warning"
              title="That date already has a snapshot"
              action={
                <Button
                  variant="quiet"
                  onClick={() => {
                    void leaveAfterConfirming(`/snapshots/${conflictDate}/edit`);
                  }}
                >
                  Open that snapshot
                </Button>
              }
            >
              <p>
                {projectDayShort(conflictDate, project)}, {formatCalendarDateLong(conflictDate)}{' '}
                already has an entry. Ravifi never merges or overwrites two entries, so either open
                that snapshot and edit it, or choose a free date here.
              </p>
            </Banner>
          )}

          <fieldset className={styles.group}>
            <legend className={styles.legend}>Measurements</legend>
            <p className={styles.note}>
              All optional. Blank means not tested. Enter 0 only if you tested and managed none.
            </p>

            <NumberField
              layout="row"
              id={id('weight')}
              label="Weight"
              mode="decimal"
              suffix="kg"
              value={values.weightKg}
              onChange={(next) => {
                setValue('weightKg', next);
              }}
              hint={HINTS.weight}
              error={fieldError('weightKg')}
              disabled={save.isPending}
            />

            <NumberField
              layout="row"
              id={id('pull-ups')}
              label="Pull-ups"
              mode="integer"
              suffix="reps"
              value={values.pullUps}
              onChange={(next) => {
                setValue('pullUps', next);
              }}
              hint={HINTS.pullUps}
              error={fieldError('pullUps')}
              disabled={save.isPending}
            />

            <NumberField
              layout="row"
              id={id('push-ups')}
              label="Strict push-ups"
              mode="integer"
              suffix="reps"
              value={values.pushUps}
              onChange={(next) => {
                setValue('pushUps', next);
              }}
              hint={HINTS.pushUps}
              error={fieldError('pushUps')}
              disabled={save.isPending}
            />

            <NumberField
              layout="row"
              id={id('pistol-left')}
              label="Pistol squats, left"
              mode="integer"
              suffix="reps"
              value={values.pistolSquatsLeft}
              onChange={(next) => {
                setValue('pistolSquatsLeft', next);
              }}
              hint={HINTS.pistolLeft}
              error={fieldError('pistolSquatsLeft')}
              disabled={save.isPending}
            />

            <NumberField
              layout="row"
              id={id('pistol-right')}
              label="Pistol squats, right"
              mode="integer"
              suffix="reps"
              value={values.pistolSquatsRight}
              onChange={(next) => {
                setValue('pistolSquatsRight', next);
              }}
              hint={HINTS.pistolRight}
              error={fieldError('pistolSquatsRight')}
              disabled={save.isPending}
            />

            {/* The distance is part of the test and of the label, not a value anyone enters
                (§ Numeric input and validation). */}
            <TimeField
              layout="row"
              id={id('run')}
              label="1 km run time"
              value={values.runSeconds}
              onChange={(next) => {
                setValue('runSeconds', next);
              }}
              hint={HINTS.run}
              error={fieldError('runSeconds')}
              disabled={save.isPending}
            />
          </fieldset>

          <TextArea
            id={id('notes')}
            label="Notes"
            value={values.notesMarkdown}
            onChange={(next) => {
              setValue('notesMarkdown', next);
            }}
            rows={6}
            maxLength={NOTES_MAX_LENGTH}
            hint={HINTS.notes}
            error={fieldError('notesMarkdown')}
            disabled={save.isPending}
          />
        </div>

        <div className={styles.actions}>
          <Button type="submit" variant="primary" loading={save.isPending} disabled={!online}>
            {existing === null ? 'Save snapshot' : 'Save changes'}
          </Button>
          <Button
            variant="quiet"
            disabled={save.isPending}
            onClick={() => {
              void leaveAfterConfirming(cancelTarget);
            }}
          >
            Cancel
          </Button>
        </div>
      </form>

      {guard.dialogProps === null ? null : <ConfirmDialog {...guard.dialogProps} />}
    </>
  );
}
