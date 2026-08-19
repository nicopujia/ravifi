/**
 * Streaming ZIP export (`architecture/08-import-export-pipeline.md` § Export).
 *
 * The serializer's whole input is {@link ExportSource}: a project and its snapshots. It has no
 * reference to an account, so credentials, email, username, profile visibility and notification
 * settings cannot leak into an archive by someone forgetting to filter them — they are not
 * reachable from here at all (`functional/07-import-export.md` § Export behavior).
 *
 * Nothing is buffered: the CSV is small and generated in memory, every photo is added to the
 * archive BY PATH and its stored bytes are copied through untouched. Re-encoding on export is
 * what would break the byte-identical restore that a round trip promises.
 */

import { stringify } from 'csv-stringify';
import yazl from 'yazl';
import {
  V1_COLUMN_NAMES,
  photoPathForDate,
  serializeProjectRow,
  serializeSnapshotRow,
  type DateString,
  type ProjectDto,
  type SnapshotDto,
} from '@ravifi/shared';
import { SNAPSHOTS_CSV_ENTRY } from './container.js';

/** The project-scoped view the exporter is allowed to see. No account fields exist on it. */
export interface ExportSource {
  project: ProjectDto;
  /** Ascending by date: the row order of `functional/07` § Version 1 CSV schema. */
  snapshots: readonly SnapshotDto[];
}

/** The attachment name of `architecture/04-api-contract.md` § Portability. */
export function exportFilename(username: string, today: DateString): string {
  return `ravifi-${username}-${today}.zip`;
}

/**
 * Header row, one project row, then one row per snapshot. An empty project still produces a valid
 * file: the header and the project row alone (`functional/07` § Export behavior).
 */
export function serializeSnapshotsCsv(source: ExportSource): Promise<Buffer> {
  const records: Record<string, string>[] = [
    serializeProjectRow({
      projectName: source.project.name,
      startDate: source.project.startDate,
      durationDays: source.project.durationDays,
    }),
    ...source.snapshots.map((snapshot) =>
      serializeSnapshotRow({
        date: snapshot.date,
        weightKg: snapshot.weightKg,
        pullUps: snapshot.pullUps,
        pushUps: snapshot.pushUps,
        pistolSquatsLeft: snapshot.pistolSquatsLeft,
        pistolSquatsRight: snapshot.pistolSquatsRight,
        runSeconds: snapshot.runSeconds,
        notesMarkdown: snapshot.notesMarkdown,
        // The archive path is derived from the date, so the CSV and the entry name cannot drift.
        photoFile: snapshot.photo ? photoPathForDate(snapshot.date) : null,
      }),
    ),
  ];

  return new Promise((resolve, reject) => {
    // `columns` comes from the shared column list: the header and the field order are the schema
    // itself, never a second hand-written list.
    stringify(
      records,
      {
        header: true,
        columns: [...V1_COLUMN_NAMES],
        record_delimiter: '\r\n',
        // csv-stringify decides to quote a field by looking for the delimiter, the quote
        // character, or the RECORD DELIMITER. With `\r\n` as the record delimiter, a note
        // containing a bare `\n` — which is every Markdown paragraph break — matched none of
        // them and was written UNQUOTED, so re-importing split one snapshot into two records and
        // lost the note. `quoted_match` adds any newline form as a quoting trigger while leaving
        // every other field minimally quoted, as the published format describes.
        quoted_match: /[\r\n]/,
      },
      (error, output) => {
        if (error) reject(error);
        else resolve(Buffer.from(output, 'utf8'));
      },
    );
  });
}

/**
 * Builds the archive and returns its output stream. `addFile` hands yazl a path, so the photo
 * bytes are read lazily as the response drains rather than assembled in memory first.
 */
export async function buildExportArchive(
  source: ExportSource,
  photoPathFor: (photoId: string) => string,
): Promise<NodeJS.ReadableStream> {
  const archive = new yazl.ZipFile();
  archive.addBuffer(await serializeSnapshotsCsv(source), SNAPSHOTS_CSV_ENTRY);
  for (const snapshot of source.snapshots) {
    if (!snapshot.photo) continue;
    archive.addFile(photoPathFor(snapshot.photo.id), photoPathForDate(snapshot.date));
  }
  archive.end();
  return archive.outputStream;
}
