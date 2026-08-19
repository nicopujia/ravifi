/**
 * `/setup` — the one screen between a verified account and its first snapshot
 * (`functional/02-accounts-projects-and-data.md` § Project setup).
 *
 * Two ways in, both ending in the same active project:
 *
 * 1. **Describe it**: a name, a start date and a positive whole number of days. The three values
 *    are judged by `projectInputSchema` from `@ravifi/shared` — the same schema the server uses —
 *    and the resulting range is shown in words as it is typed, because "Day 1000" is easier to
 *    agree with as a date than as a number.
 * 2. **Import it**: a compatible Ravifi CSV or ZIP establishes the project and its snapshots in
 *    one step (`functional/07-import-export.md`). The preview is shown and confirmed here rather
 *    than at `/settings/portability`, which is behind the very project this page creates.
 *
 * There is no project switcher and no second project: an account has exactly one
 * (`functional/02` § Project setup).
 */

import { useId, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  QUERY_KEYS,
  formatDateString,
  isValidDateString,
  issuesFromZodError,
  projectInputSchema,
  projectRange,
  type ImportConfirmResponse,
  type ImportPreviewResponse,
  type ProjectInput,
  type ProjectResponse,
} from '@ravifi/shared';
import { Banner, Button, Card, DateField, NumberField, Spinner, TextInput } from '../../ui';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { ApiError, api } from '../../lib/api';
import { useConnectivity } from '../../lib/connectivity';
import { formatCalendarDateLong } from '../../lib/format';
import { messageForApiError, messageForFieldCode, messageForImportIssue } from '../../lib/messages';
import { useInvalidateProgress } from '../../lib/queries';
import styles from './SetupRoute.module.css';

/** The default a person is most likely to want, and the only number this file suggests. */
const SUGGESTED_DURATION = '1000';

/** The multipart part name of `POST /api/import/preview`. */
const IMPORT_FILE_PART = 'file';

const IMPORT_ACCEPT = '.csv,.zip,text/csv,application/zip';

function todayLocalDate(now: Date = new Date()): string {
  return formatDateString({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

/** The numeric duration, or `NaN` when the text is not a plain whole number the schema can judge. */
function parseDuration(raw: string): number {
  const text = raw.trim();
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

export default function SetupRoute(): ReactElement {
  useDocumentTitle('Project setup');

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const invalidateProgress = useInvalidateProgress();
  const { online } = useConnectivity();
  const idPrefix = useId();

  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState(() => todayLocalDate());
  const [duration, setDuration] = useState(SUGGESTED_DURATION);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** Both routes into a project end here: the caches that describe "you have one" are refreshed. */
  async function adoptProject(): Promise<void> {
    await Promise.all([
      invalidateProgress(),
      // `account.hasProject` changes with this too, and it is what the rest of the app reads.
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.session }),
    ]);
    navigate('/timeline', { replace: true });
  }

  /* -- describe it --------------------------------------------------------------------------- */

  const create = useMutation({
    mutationFn: (input: ProjectInput) => api.post<ProjectResponse>('/api/project', input),
    onSuccess: adoptProject,
    onError: (error: unknown) => {
      // The server speaks the same field codes the shared schema does, so a rejection lands on
      // the same input with the same sentence.
      if (!(error instanceof ApiError)) return;
      const fields = error.fields;
      if (fields !== undefined) setFieldErrors((current) => ({ ...current, ...fields }));
    },
  });

  const range = useMemo(() => {
    const durationDays = parseDuration(duration);
    if (!isValidDateString(startDate) || !Number.isInteger(durationDays) || durationDays < 1) {
      return null;
    }
    return projectRange({ startDate, durationDays });
  }, [startDate, duration]);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const candidate = { name: name.trim(), startDate, durationDays: parseDuration(duration) };
    const parsed = projectInputSchema.safeParse(candidate);
    if (!parsed.success) {
      setFieldErrors(issuesFromZodError(parsed.error));
      return;
    }

    setFieldErrors({});
    create.mutate(parsed.data);
  }

  function fieldError(key: string): string | undefined {
    const code = fieldErrors[key];
    return code === undefined ? undefined : messageForFieldCode(code);
  }

  /* -- import it ----------------------------------------------------------------------------- */

  const [staging, setStaging] = useState<ImportPreviewResponse | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  const preview = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append(IMPORT_FILE_PART, file, file.name);
      return api.postForm<ImportPreviewResponse>('/api/import/preview', form);
    },
    onSuccess: (response) => {
      setStaging(response);
    },
  });

  const confirmImport = useMutation({
    mutationFn: (stagingId: string) =>
      // Nothing exists yet to conflict with, so the policy is the harmless one either way.
      api.post<ImportConfirmResponse>('/api/import/confirm', {
        stagingId,
        conflictPolicy: 'skip',
      }),
    onSuccess: adoptProject,
  });

  function handleFile(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file === undefined) return;
    setStaging(null);
    setFileName(file.name);
    confirmImport.reset();
    preview.mutate(file);
  }

  const previewData = staging?.preview ?? null;
  const blocked = (previewData?.blocking.length ?? 0) > 0;
  const id = (key: string): string => `${idPrefix}-${key}`;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>Set up your project</h1>
        <p className={styles.lead}>
          A project is a start date and a number of days. Every snapshot you record is placed inside
          it, which is what turns a calendar date into “Day 237”.
        </p>
      </header>

      {online ? null : (
        <Banner kind="offline" title="Setup needs the server">
          <p>
            Ravifi cannot reach the server, so a project cannot be created yet. Nothing you type
            here is lost; try again once you are back online.
          </p>
        </Banner>
      )}

      {create.isError ? (
        <Banner kind="error" title="The project was not created">
          <p>{messageForApiError(create.error)}</p>
        </Banner>
      ) : null}

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          id={id('name')}
          label="Project name"
          required
          value={name}
          onChange={setName}
          maxLength={80}
          autoComplete="off"
          placeholder="A thousand days"
          hint="Anything that names this stretch of training. You can change it later."
          error={fieldError('name')}
          disabled={create.isPending}
          autoFocus
        />

        <DateField
          id={id('start')}
          label="Start date"
          required
          value={startDate}
          onChange={setStartDate}
          hint="Day 1 of the project. A past date is fine — snapshots can be recorded on any day inside the range."
          error={fieldError('startDate')}
          disabled={create.isPending}
        />

        <NumberField
          id={id('duration')}
          label="Duration"
          required
          mode="integer"
          suffix="days"
          value={duration}
          onChange={setDuration}
          hint="A whole number of days, counted from and including Day 1."
          error={fieldError('durationDays')}
          disabled={create.isPending}
        />

        {range === null ? null : (
          <p className={styles.range}>
            Day 1 is {formatCalendarDateLong(range.firstDate)}, and the last day is{' '}
            {formatCalendarDateLong(range.lastDate)}.
          </p>
        )}

        <div className={styles.actions}>
          <Button type="submit" variant="primary" loading={create.isPending} disabled={!online}>
            Create project
          </Button>
        </div>
      </form>

      <section className={styles.import} aria-labelledby={id('import-heading')}>
        <h2 id={id('import-heading')} className={styles.importTitle}>
          Or bring an existing project
        </h2>
        <p className={styles.lead}>
          A Ravifi CSV export sets up the project and its entries; a ZIP export brings the photos
          with it. Nothing is written until you confirm what the file contains.
        </p>

        <div className={styles.fileRow}>
          <label className={styles.fileLabel} htmlFor={id('import-file')}>
            Ravifi CSV or ZIP file
          </label>
          <input
            id={id('import-file')}
            className={styles.fileInput}
            type="file"
            accept={IMPORT_ACCEPT}
            onChange={handleFile}
            disabled={preview.isPending || confirmImport.isPending}
          />
          {fileName === null ? null : <p className={styles.fileName}>Chosen file: {fileName}</p>}
        </div>

        {preview.isPending ? (
          <p className={styles.status}>
            <Spinner label="Reading the file" />
            <span>Reading the file…</span>
          </p>
        ) : null}

        {preview.isError ? (
          <Banner kind="error" title="That file could not be read">
            <p>{messageForApiError(preview.error)}</p>
          </Banner>
        ) : null}

        {confirmImport.isError ? (
          <Banner kind="error" title="Nothing was imported">
            <p>{messageForApiError(confirmImport.error)}</p>
          </Banner>
        ) : null}

        {previewData === null || staging === null ? null : (
          <Card emphasis="primary">
            <div className={styles.preview}>
              <h3 className={styles.previewTitle}>What this file would create</h3>
              <dl className={styles.summary}>
                <div className={styles.summaryRow}>
                  <dt>Project</dt>
                  <dd>{previewData.source.projectName}</dd>
                </div>
                <div className={styles.summaryRow}>
                  <dt>Range</dt>
                  <dd>
                    {formatCalendarDateLong(previewData.source.startDate)} to{' '}
                    {formatCalendarDateLong(previewData.source.endDate)} (
                    {previewData.source.durationDays} days)
                  </dd>
                </div>
                <div className={styles.summaryRow}>
                  <dt>Snapshots</dt>
                  <dd>
                    {previewData.counts.validRows} valid of {previewData.counts.totalRows} rows,{' '}
                    {previewData.counts.photosPresent} with a photo,{' '}
                    {previewData.counts.photosMissing} without one
                  </dd>
                </div>
                {previewData.counts.invalidRows === 0 ? null : (
                  <div className={styles.summaryRow}>
                    <dt>Skipped</dt>
                    <dd>{previewData.counts.invalidRows} rows cannot be read and are left out</dd>
                  </div>
                )}
              </dl>

              {previewData.invalidRows.length === 0 ? null : (
                <div className={styles.issues}>
                  <h4 className={styles.issuesTitle}>Rows that will be skipped</h4>
                  <ul className={styles.issueList}>
                    {previewData.invalidRows.map((row) => (
                      <li key={row.rowNumber}>
                        Row {row.rowNumber}:{' '}
                        {row.issues.map((issue) => messageForImportIssue(issue)).join(' ')}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {blocked ? (
                <Banner kind="warning" title="This file cannot be applied">
                  <p>
                    It describes a range that conflicts with data already stored. Create the project
                    by hand instead, or import from Settings once the project exists.
                  </p>
                </Banner>
              ) : null}

              <div className={styles.actions}>
                <Button
                  variant="primary"
                  loading={confirmImport.isPending}
                  disabled={!online || blocked}
                  onClick={() => {
                    confirmImport.mutate(staging.stagingId);
                  }}
                >
                  Create project from this file
                </Button>
                <Button
                  variant="quiet"
                  disabled={confirmImport.isPending}
                  onClick={() => {
                    setStaging(null);
                    setFileName(null);
                    preview.reset();
                  }}
                >
                  Choose a different file
                </Button>
              </div>
            </div>
          </Card>
        )}
      </section>
    </div>
  );
}
