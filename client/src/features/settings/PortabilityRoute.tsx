/**
 * `/settings/portability` — export and import (`functional/07-import-export.md`).
 *
 * Export is one authenticated request: the ZIP arrives as a blob and is handed to the browser,
 * because navigating to the endpoint would throw away a response already paid for.
 *
 * Import is deliberately two phases, and the first one changes nothing. The file is uploaded, the
 * server stages it and answers with a preview, and this view renders that preview in full — what
 * the file says the project is, what confirming would change about the active project, the totals,
 * and every invalid row with its CSV line number and a human sentence. Only then is a conflict
 * policy chosen for the whole operation, with the consequence of each spelled out, and only then
 * can it be confirmed. A policy the server reports as blocking cannot be chosen at all, and the
 * dates that block it are shown.
 */

import { useId, useState } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import { Link } from 'react-router-dom';
import type {
  ConflictPolicy,
  ImportConfirmResponse,
  ImportPreview,
  ImportPreviewResponse,
  ImportResult,
} from '@ravifi/shared';
import {
  Banner,
  Button,
  ConfirmDialog,
  Field,
  LinkButton,
  StatList,
  VisuallyHidden,
  cx,
  type StatProps,
} from '../../ui';
import { ApiError, api } from '../../lib/api';
import { useConnectivity } from '../../lib/connectivity';
import { triggerDownload } from '../../lib/download';
import { formatCalendarDate } from '../../lib/format';
import { messageForApiError, messageForImportIssue } from '../../lib/messages';
import { useInvalidateProgress } from '../../lib/queries';
import { SettingsPage, SettingsSection } from './SettingsPage';
import { formatInstant } from './format-instant';
import styles from './PortabilityRoute.module.css';

const PROJECT_CHANGE_LABELS: Record<ImportPreview['projectChanges'][number]['field'], string> = {
  name: 'Project name',
  startDate: 'Start date',
  durationDays: 'Duration',
};

function describeChangeValue(
  field: ImportPreview['projectChanges'][number]['field'],
  value: string,
): string {
  if (field === 'startDate') return formatCalendarDate(value);
  if (field === 'durationDays') return `${value} days`;
  return value;
}

/** `details.blockingDates` of an `import_range_conflict`, defended against a surprising shape. */
function blockingDatesOf(error: ApiError): string[] {
  const raw = error.details?.['blockingDates'];
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is string => typeof entry === 'string');
}

function DateList({ dates }: { dates: string[] }): ReactElement {
  return (
    <ul className={styles.dates}>
      {dates.map((date) => (
        <li className={styles.date} key={date}>
          {formatCalendarDate(date)}
        </li>
      ))}
    </ul>
  );
}

export default function PortabilityRoute(): ReactElement {
  const fieldId = useId();
  const fileId = `${fieldId}-file`;
  const policyName = `${fieldId}-policy`;

  const { online } = useConnectivity();
  const invalidateProgress = useInvalidateProgress();

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportedName, setExportedName] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [checking, setChecking] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [staged, setStaged] = useState<ImportPreviewResponse | null>(null);
  const [policy, setPolicy] = useState<ConflictPolicy>('skip');

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmBlocking, setConfirmBlocking] = useState<string[] | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const preview = staged?.preview ?? null;
  const blockedPolicies = new Set((preview?.blocking ?? []).map((entry) => entry.policy));
  const policyBlocked = blockedPolicies.has(policy);

  async function runExport(): Promise<void> {
    setExporting(true);
    setExportError(null);
    setExportedName(null);
    try {
      const download = await api.blob('/api/export');
      triggerDownload(download.blob, download.filename);
      setExportedName(download.filename);
    } catch (error) {
      setExportError(messageForApiError(error));
    } finally {
      setExporting(false);
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>): void {
    setFile(event.target.files?.[0] ?? null);
    setStaged(null);
    setPreviewError(null);
    setResult(null);
    setConfirmBlocking(null);
  }

  async function runPreview(): Promise<void> {
    if (file === null) return;
    setChecking(true);
    setPreviewError(null);
    setResult(null);
    setConfirmBlocking(null);
    try {
      const form = new FormData();
      form.append('file', file, file.name);
      const response = await api.postForm<ImportPreviewResponse>('/api/import/preview', form);
      setStaged(response);
      // Never land on a policy the server has already said it will refuse.
      const blocked = new Set(response.preview.blocking.map((entry) => entry.policy));
      setPolicy(blocked.has('skip') && !blocked.has('replace') ? 'replace' : 'skip');
    } catch (error) {
      setPreviewError(messageForApiError(error));
    } finally {
      setChecking(false);
    }
  }

  async function runConfirm(): Promise<void> {
    if (staged === null) return;
    setConfirming(true);
    setConfirmError(null);
    setConfirmBlocking(null);
    try {
      const response = await api.post<ImportConfirmResponse>('/api/import/confirm', {
        stagingId: staged.stagingId,
        conflictPolicy: policy,
      });
      // Project range, day numbers, deltas and charts all move together after an import.
      await invalidateProgress();
      setResult(response.result);
      setStaged(null);
      setFile(null);
      setConfirmOpen(false);
    } catch (error) {
      setConfirmError(messageForApiError(error));
      if (error instanceof ApiError) {
        if (error.code === 'import_range_conflict') setConfirmBlocking(blockingDatesOf(error));
        // A staged upload that timed out cannot be confirmed at all; the file has to be re-read.
        if (error.code === 'import_staging_expired') {
          setStaged(null);
          setConfirmOpen(false);
          setPreviewError(messageForApiError(error));
        }
      }
    } finally {
      setConfirming(false);
    }
  }

  const totals: StatProps[] =
    preview === null
      ? []
      : [
          { label: 'Snapshot rows', value: String(preview.counts.totalRows) },
          { label: 'Valid rows', value: String(preview.counts.validRows) },
          { label: 'Invalid rows', value: String(preview.counts.invalidRows) },
          { label: 'New dates', value: String(preview.counts.newDates) },
          { label: 'Same-date conflicts', value: String(preview.counts.conflicts) },
          { label: 'Rows with a photo', value: String(preview.counts.photosPresent) },
          { label: 'Rows without a photo', value: String(preview.counts.photosMissing) },
        ];

  return (
    <SettingsPage
      title="Export and import"
      lead={
        <p>
          Your project is portable. An export is a complete ZIP backup you keep; an import reads a
          Ravifi CSV or ZIP back in. The accepted format is documented at{' '}
          <Link to="/docs/csv-format">the CSV and ZIP format page</Link>.
        </p>
      }
    >
      <SettingsSection
        id="portability-export"
        title="Export"
        description={
          <>
            <p>
              The archive contains <code>snapshots.csv</code> at its root and every stored photo
              under <code>photos/</code>: the project name, start date and duration, every snapshot
              date, every measurement including tested zeroes, every blank, the Markdown source of
              your notes, and the photo-present state of each snapshot.
            </p>
            <p>
              It never contains your password, your email address, your username, your profile
              visibility or your reminder settings — those are account data, not project data.
              Exporting changes nothing, and the file is yours to keep: Ravifi never deletes a
              download.
            </p>
          </>
        }
      >
        {exportError === null ? null : <Banner kind="error">{exportError}</Banner>}
        {exportedName === null ? null : (
          <Banner kind="success" title="Export downloaded">
            <p>
              Saved as <code>{exportedName}</code>.
            </p>
          </Banner>
        )}
        {online ? null : (
          <Banner kind="offline" title="Export needs a connection">
            <p>
              The archive is built by the server from your stored project, and nothing is kept in
              this browser to fall back on. Try again once you are back online.
            </p>
          </Banner>
        )}
        <div>
          <Button
            variant="primary"
            loading={exporting}
            disabled={!online}
            onClick={() => {
              void runExport();
            }}
          >
            Download export (.zip)
          </Button>
        </div>
      </SettingsSection>

      <SettingsSection
        id="portability-import"
        title="Import"
        description={
          <>
            <p>
              Choose a Ravifi <code>snapshots.csv</code> or a ZIP archive containing one at its
              root. Ravifi reads the file and shows you exactly what it would do.{' '}
              <strong>Nothing changes until you confirm.</strong>
            </p>
            <p>
              A plain CSV carries no photos, so its photo column must be empty; a ZIP brings the
              photos it references.
            </p>
          </>
        }
      >
        {result === null ? null : (
          <Banner kind="success" title="Import applied">
            <p>The file was applied in full. Your timeline, comparisons and charts now include it.</p>
            <StatList
              dense
              items={[
                { label: 'Snapshots imported', value: String(result.imported) },
                { label: 'Snapshots replaced', value: String(result.replaced) },
                { label: 'Conflicts skipped', value: String(result.conflictSkipped) },
                { label: 'Invalid rows skipped', value: String(result.invalidSkipped) },
              ]}
            />
            <p>
              The active project is now &ldquo;{result.project.name}&rdquo;, running from{' '}
              {formatCalendarDate(result.project.firstDate)} to{' '}
              {formatCalendarDate(result.project.lastDate)} over{' '}
              {String(result.project.durationDays)} days.
            </p>
          </Banner>
        )}

        {previewError === null ? null : <Banner kind="error">{previewError}</Banner>}
        {online ? null : (
          <Banner kind="offline" title="Import needs a connection">
            <p>
              The file is read and applied by the server. Ravifi holds no queue, so nothing is
              stored to apply later.
            </p>
          </Banner>
        )}

        <Field
          htmlFor={fileId}
          label="Ravifi CSV or ZIP file"
          hint="Reading the file changes nothing. You will see a full preview before anything is applied."
        >
          <input
            id={fileId}
            className={styles.file}
            type="file"
            accept=".csv,.zip,text/csv,application/zip"
            onChange={chooseFile}
          />
        </Field>

        <div className={styles.actions}>
          <Button
            variant="primary"
            loading={checking}
            disabled={file === null || !online}
            onClick={() => {
              void runPreview();
            }}
          >
            Check this file
          </Button>
          {staged === null ? null : (
            <Button
              variant="quiet"
              onClick={() => {
                setStaged(null);
                setPreviewError(null);
                setConfirmBlocking(null);
              }}
            >
              Discard this preview
            </Button>
          )}
        </div>
      </SettingsSection>

      {preview === null || staged === null ? null : (
        <SettingsSection
          id="portability-preview"
          title="Preview"
          description={
            <p>
              Read from {preview.kind === 'zip' ? 'a ZIP archive' : 'a plain CSV file'}. Nothing has
              been changed. This preview can be confirmed until{' '}
              {formatInstant(staged.expiresAt)}, after which the file must be read again.
            </p>
          }
        >
          <h3 className={styles.subheading}>The project this file describes</h3>
          <StatList
            dense
            items={[
              { label: 'Project name', value: preview.source.projectName },
              { label: 'Start date', value: formatCalendarDate(preview.source.startDate) },
              { label: 'End date', value: formatCalendarDate(preview.source.endDate) },
              { label: 'Duration', value: `${String(preview.source.durationDays)} days` },
            ]}
          />

          <h3 className={styles.subheading}>What confirming would change about your project</h3>
          {preview.projectChanges.length === 0 ? (
            <p>
              Nothing. The file&rsquo;s project name, start date and duration already match your
              active project.
            </p>
          ) : (
            <>
              <ul className={styles.changes}>
                {preview.projectChanges.map((change) => (
                  <li className={styles.change} key={change.field}>
                    <span className={styles.changeField}>{PROJECT_CHANGE_LABELS[change.field]}</span>
                    <span className={styles.changeValues}>
                      <span className={styles.changeFrom}>
                        {describeChangeValue(change.field, change.from)}
                      </span>
                      <span aria-hidden="true">→</span>
                      <span className={styles.changeTo}>
                        <VisuallyHidden>becomes </VisuallyHidden>
                        {describeChangeValue(change.field, change.to)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <p>
                Applying a new start date or duration renumbers every project day and recalculates
                future reminder dates, exactly as editing the project by hand would. No snapshot
                changes its calendar date.
              </p>
            </>
          )}

          <h3 className={styles.subheading}>Totals</h3>
          <StatList items={totals} />

          {preview.invalidRows.length === 0 ? (
            <p>Every row in this file is valid.</p>
          ) : (
            <>
              <h3 className={styles.subheading}>
                Invalid rows ({String(preview.invalidRows.length)})
              </h3>
              <p>
                These rows are skipped. Everything else in the file is still imported; fix them in
                the file and read it again if you want them too.
              </p>
              <ul className={styles.invalidRows}>
                {preview.invalidRows.map((row) => (
                  <li className={styles.invalidRow} key={row.rowNumber}>
                    <p className={styles.invalidRowNumber}>CSV row {String(row.rowNumber)}</p>
                    <ul className={styles.invalidReasons}>
                      {row.issues.map((issue) => (
                        <li key={`${issue.field ?? '_'}-${issue.code}`}>
                          {messageForImportIssue(issue)}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3 className={styles.subheading}>Same-date conflicts</h3>
          <p>
            {preview.counts.conflicts === 0
              ? 'No date in this file already exists in your project, so this choice changes nothing for this import. It still applies to the whole operation.'
              : `${String(preview.counts.conflicts)} ${
                  preview.counts.conflicts === 1 ? 'date in this file already exists' : 'dates in this file already exist'
                } in your project. One policy applies to the whole import — it is not chosen row by row.`}
          </p>

          <fieldset className={styles.policyGroup}>
            <legend className={styles.policyLegend}>Conflict policy</legend>

            {(['skip', 'replace'] as const).map((option) => {
              const selected = policy === option;
              const blocked = blockedPolicies.has(option);
              const blocking = preview.blocking.find((entry) => entry.policy === option);
              return (
                <div
                  className={cx(styles.policy, selected && styles.policySelected)}
                  key={option}
                >
                  <div className={styles.policyHead}>
                    <input
                      className={styles.policyInput}
                      type="radio"
                      id={`${policyName}-${option}`}
                      name={policyName}
                      value={option}
                      checked={selected}
                      disabled={blocked}
                      onChange={() => {
                        setPolicy(option);
                        setConfirmBlocking(null);
                      }}
                    />
                    <label className={styles.policyLabel} htmlFor={`${policyName}-${option}`}>
                      {option === 'skip' ? 'Skip conflicts' : 'Replace conflicts'}
                    </label>
                    <span className={styles.policyState}>
                      {blocked ? 'Cannot be used' : selected ? 'Selected' : 'Not selected'}
                    </span>
                  </div>

                  {option === 'skip' ? (
                    <p className={styles.policyBody}>
                      Every existing snapshot whose date also appears in the file is left exactly as
                      it is, photo included, and the file&rsquo;s row for that date is not imported.{' '}
                      {String(preview.counts.newDates)} new{' '}
                      {preview.counts.newDates === 1 ? 'snapshot' : 'snapshots'} would be added and{' '}
                      {String(preview.counts.conflicts)}{' '}
                      {preview.counts.conflicts === 1 ? 'row' : 'rows'} skipped.
                    </p>
                  ) : (
                    <p className={styles.policyBody}>
                      Each existing snapshot whose date appears in the file is replaced in full:
                      measurements, blanks, notes and photo state all come from the imported row. A
                      blank metric replaces a recorded value with a blank, and a row with an empty
                      photo column <strong>removes that snapshot&rsquo;s existing photo</strong>.{' '}
                      {String(preview.counts.newDates)} new{' '}
                      {preview.counts.newDates === 1 ? 'snapshot' : 'snapshots'} would be added and{' '}
                      {String(preview.counts.conflicts)} existing{' '}
                      {preview.counts.conflicts === 1 ? 'snapshot' : 'snapshots'} replaced. Replaced
                      data cannot be recovered from Ravifi.
                    </p>
                  )}

                  {blocking === undefined ? null : (
                    <Banner kind="error" title="This policy cannot be confirmed">
                      <p>
                        Confirming with it would leave{' '}
                        {blocking.blockingDates.length === 1
                          ? 'a snapshot'
                          : `${String(blocking.blockingDates.length)} snapshots`}{' '}
                        outside the project range this file describes, and Ravifi will not delete
                        them silently:
                      </p>
                      <DateList dates={blocking.blockingDates} />
                      <p>
                        Use the other policy, widen the range in the file&rsquo;s project row, or
                        delete those snapshots first.
                      </p>
                    </Banner>
                  )}
                </div>
              );
            })}
          </fieldset>

          {confirmBlocking === null ? null : (
            <Banner kind="error" title="The import was refused">
              <p>
                Nothing was changed. These existing snapshots would fall outside the imported
                project range:
              </p>
              <DateList dates={confirmBlocking} />
            </Banner>
          )}

          <div className={styles.actions}>
            <Button
              variant="primary"
              disabled={policyBlocked || !online}
              onClick={() => {
                setConfirmError(null);
                setConfirmOpen(true);
              }}
            >
              Confirm import…
            </Button>
            <LinkButton to="/docs/csv-format">Read the format documentation</LinkButton>
          </div>
          {policyBlocked ? (
            <p className={styles.blockedNote}>
              The selected policy cannot be confirmed. Choose the other one to continue.
            </p>
          ) : null}
        </SettingsSection>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={policy === 'replace' ? 'Import and replace conflicting snapshots?' : 'Import this file?'}
        confirmLabel={policy === 'replace' ? 'Import and replace' : 'Import'}
        danger={policy === 'replace'}
        busy={confirming}
        error={confirmError ?? undefined}
        body={
          preview === null ? (
            <p>Read a file first.</p>
          ) : (
            <>
              <p>
                {String(preview.counts.newDates)} new{' '}
                {preview.counts.newDates === 1 ? 'snapshot' : 'snapshots'} will be added,{' '}
                {String(preview.counts.invalidRows)} invalid{' '}
                {preview.counts.invalidRows === 1 ? 'row' : 'rows'} skipped, and{' '}
                {String(preview.counts.conflicts)} conflicting{' '}
                {preview.counts.conflicts === 1 ? 'date' : 'dates'}{' '}
                {policy === 'replace' ? 'replaced in full' : 'left untouched'}.
              </p>
              {policy === 'replace' && preview.counts.conflicts > 0 ? (
                <p>
                  Replacing applies the imported values, blanks and photo state in full. Existing
                  photos on those dates are removed when the file has no photo for them, and the
                  replaced data cannot be recovered from Ravifi.
                </p>
              ) : null}
              {preview.projectChanges.length === 0 ? null : (
                <p>
                  Your project&rsquo;s{' '}
                  {preview.projectChanges
                    .map((change) => PROJECT_CHANGE_LABELS[change.field].toLowerCase())
                    .join(', ')}{' '}
                  will be updated from the file. Snapshot dates never move.
                </p>
              )}
              <p>Everything is applied together, or nothing is.</p>
            </>
          )
        }
        onCancel={() => {
          setConfirmOpen(false);
        }}
        onConfirm={() => {
          void runConfirm();
        }}
      />
    </SettingsPage>
  );
}
