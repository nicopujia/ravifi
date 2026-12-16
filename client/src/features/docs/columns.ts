/**
 * The published column table of `/docs/csv-format`, generated from `V1_COLUMNS`.
 *
 * `docs/csv-format.md` carries the prose and leaves a `<!-- COLUMN_TABLE -->` marker where the
 * table belongs. Generating that table from the descriptors — rather than writing it out in the
 * file — is what makes it impossible for the published format to drift from the codec that reads
 * and writes the files (`functional/07-import-export.md` § Public format documentation,
 * `architecture/06-client-architecture.md` § Documentation pages).
 */

import { V1_COLUMNS, type ColumnDescriptor } from '@ravifi/shared';

/** The comment `docs/csv-format.md` reserves for the generated table. */
export const COLUMN_TABLE_MARKER = '<!-- COLUMN_TABLE -->';

/** A cell value can never introduce a column separator of its own. */
function cell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

/** The requirement table: one row per column, in export order. */
export function columnTableMarkdown(columns: readonly ColumnDescriptor[] = V1_COLUMNS): string {
  const lines = ['| Column | Requirement |', '| --- | --- |'];
  for (const column of columns) {
    const requirement = column.requirement === 'required' ? 'Required' : 'Optional';
    lines.push(`| \`${cell(column.name)}\` | ${requirement} |`);
  }
  return lines.join('\n');
}

/** What each column holds and how its value is written, straight from the descriptors. */
export function columnDetailMarkdown(columns: readonly ColumnDescriptor[] = V1_COLUMNS): string {
  return columns
    .map(
      (column) =>
        `- **\`${column.name}\`** — ${column.description} *Written as:* ${column.serialization}`,
    )
    .join('\n');
}

/** The whole generated block: a lead-in sentence, the table, then the per-column detail. */
export function columnSectionMarkdown(columns: readonly ColumnDescriptor[] = V1_COLUMNS): string {
  return [
    `Every file carries all ${String(columns.length)} columns, matched by header name rather than by position. An **Optional** column must be present too, but its cells may be empty.`,
    '',
    columnTableMarkdown(columns),
    '',
    '### What each column holds',
    '',
    columnDetailMarkdown(columns),
  ].join('\n');
}

/**
 * Substitutes the generated block into the documentation source.
 *
 * A source that has lost its marker still gets the table — appended rather than dropped — because
 * publishing the format page without its columns would be worse than publishing it with the table
 * in an unexpected place.
 */
export function withColumnTable(
  source: string,
  columns: readonly ColumnDescriptor[] = V1_COLUMNS,
): string {
  const block = columnSectionMarkdown(columns);
  if (source.includes(COLUMN_TABLE_MARKER)) {
    return source.split(COLUMN_TABLE_MARKER).join(block);
  }
  return `${source.trimEnd()}\n\n## Columns\n\n${block}\n`;
}
