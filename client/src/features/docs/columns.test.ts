/*
 * The published format table is generated, so what is worth testing is that it stays a faithful
 * rendering of `V1_COLUMNS`.
 */

import { V1_COLUMNS } from '@ravifi/shared';
import { describe, expect, it } from 'vitest';

import {
  COLUMN_TABLE_MARKER,
  columnDetailMarkdown,
  columnTableMarkdown,
  withColumnTable,
} from './columns';

describe('columnTableMarkdown', () => {
  it('renders one row per column, in export order', () => {
    const rows = columnTableMarkdown().split('\n').slice(2);
    expect(rows).toHaveLength(V1_COLUMNS.length);
    rows.forEach((row, index) => {
      expect(row.startsWith(`| \`${V1_COLUMNS[index]?.name ?? ''}\` |`)).toBe(true);
    });
  });

  it('states which columns may have empty cells', () => {
    const table = columnTableMarkdown();
    expect(table).toContain('| `snapshot_date` | Required |');
    expect(table).toContain('| `weight_kg` | Optional |');
  });
});

describe('columnDetailMarkdown', () => {
  it('carries the descriptor copy verbatim', () => {
    const detail = columnDetailMarkdown();
    for (const column of V1_COLUMNS) {
      expect(detail).toContain(column.description);
      expect(detail).toContain(column.serialization);
    }
  });
});

describe('withColumnTable', () => {
  it('replaces the marker in the documentation source', () => {
    const result = withColumnTable(`before\n\n${COLUMN_TABLE_MARKER}\n\nafter`);
    expect(result).not.toContain(COLUMN_TABLE_MARKER);
    expect(result).toContain('| Column | Requirement |');
    expect(result.indexOf('before')).toBeLessThan(result.indexOf('| Column |'));
    expect(result.indexOf('| Column |')).toBeLessThan(result.indexOf('after'));
  });

  it('still publishes the columns when the marker has gone missing', () => {
    const result = withColumnTable('# Format\n\nProse with no marker.\n');
    expect(result).toContain('| Column | Requirement |');
  });
});
