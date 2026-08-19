/**
 * `/docs/csv-format` — the published CSV and ZIP format
 * (`functional/07-import-export.md` § Public format documentation).
 *
 * The prose is `docs/csv-format.md`, the repository's own documentation, so the page and the file a
 * maintainer edits cannot drift. The column table is not in that file: it is generated from
 * `V1_COLUMNS` in `@ravifi/shared` and substituted for the `<!-- COLUMN_TABLE -->` marker, so the
 * published format is produced by the same descriptors the importer and exporter read.
 *
 * The page is public and needs no session: someone writing a compatible file has no reason to have
 * an account.
 */

import { useMemo } from 'react';
import type { ReactElement } from 'react';
import source from '../../../../docs/csv-format.md?raw';
import { DocPage } from '../../content/DocPage';
import { withColumnTable } from './columns';
import styles from './CsvFormatRoute.module.css';

export default function CsvFormatRoute(): ReactElement {
  const markdown = useMemo(() => withColumnTable(source), []);

  return (
    <div className={styles.page}>
      <DocPage source={markdown} documentTitle="CSV and ZIP format" />
    </div>
  );
}
