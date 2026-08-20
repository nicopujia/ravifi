/**
 * `/setup` — the one screen between a verified account and its first snapshot
 * (`functional/02-accounts-projects-and-data.md` § Project setup).
 *
 * Two ways in, both ending in the same single active project:
 *
 * 1. **Describe it** with {@link ProjectEditForm}, the same form `/settings/project` edits it
 *    with, so the validator, the field messages and the live range preview are written once.
 * 2. **Import it**: a compatible Ravifi CSV or ZIP establishes the project and its snapshots in
 *    one step (`functional/07-import-export.md` § Import). The preview and confirmation are shown
 *    here rather than linked to `/settings/portability`, because that route lives behind the very
 *    project this page exists to create.
 *
 * Both paths finish the same way: the caches that describe "you have a project" are invalidated
 * together and the timeline takes over. An account has exactly one project and there is no
 * switcher (`functional/02` § Project setup).
 */

import { useId, useState } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  QUERY_KEYS,
  type ImportConfirmResponse,
  type ImportPreviewResponse,
  type ProjectInput,
  type ProjectResponse,
} from '@ravifi/shared';
import { Banner, Button, Card, Spinner } from '../../ui';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { api } from '../../lib/api';
import { useConnectivity } from '../../lib/connectivity';
import { formatCalendarDateLong } from '../../lib/format';
import { messageForApiError, messageForImportIssue } from '../../lib/messages';
import { useInvalidateProgress } from '../../lib/queries';
import { ProjectEditForm } from './ProjectEditForm';
import styles from './SetupRoute.module.css';

/** The multipart part name of `POST /api/import/preview`. */
const IMPORT_FILE_PART = 'file';

const IMPORT_ACCEPT = '.csv,.zip,text/csv,application/zip';

const OFFLINE_REASON =
  'Ravifi cannot reach the server, so a project cannot be created yet. Nothing you have typed is lost.';

export default function SetupRoute(): ReactElement {
  useDocumentTitle('Project setup');

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const invalidateProgress = useInvalidateProgress();
  const { online } = useConnectivity();
  const idPrefix = useId();

  /** Both routes into a project end here: everything that describes "you have one" is refreshed. */
  async function adoptProject(): Promise<void> {
    await Promise.all([
      invalidateProgress(),
      // `account.hasProject` changes with this too, and it is what the rest of the app reads.
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.session }),
    ]);
    navigate('/timeline', { replace: true });
  }

  /* -- import an existing project ------------------------------------------------------------ */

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
      // There is nothing stored yet for a date to conflict with, so the policy cannot change the
      // outcome; `skip` is the one that could never overwrite anything.
      api.post<ImportConfirmResponse>('/api/import/confirm', {
        stagingId,
        conflictPolicy: 'skip',
      }),
    onSuccess: adoptProject,
  });

  function handleFile(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // Choosing the same file twice must fire again: the input is emptied before anything else.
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
          A project is a start date and a number of days. Every snapshot is placed inside it, which
          is what turns a calendar date into a day number.
        </p>
      </header>

      <ProjectEditForm
        project={null}
        submitLabel="Create project"
        onSubmit={async (input: ProjectInput) => {
          await api.post<ProjectResponse>('/api/project', input);
          await adoptProject();
        }}
        disabledReason={online ? undefined : OFFLINE_REASON}
      />

      <section className={styles.import} aria-labelledby={id('import-heading')}>
        <h2 id={id('import-heading')} className={styles.importTitle}>
          Or bring an existing project
        </h2>
        <p className={styles.lead}>
          A Ravifi CSV export sets up the project and its entries; a ZIP export brings the photos
          with it. Nothing is written until you have seen what the file contains and confirmed it.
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
                    by hand above instead.
                  </p>
                </Banner>
              ) : null}

              {online ? null : (
                <Banner kind="offline" title="Importing needs the server">
                  <p>{OFFLINE_REASON}</p>
                </Banner>
              )}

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
