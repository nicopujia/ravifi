/*
 * The published format table is generated, so what is worth testing is that it stays a faithful
 * rendering of `V1_COLUMNS` — in particular that "Blank" is derived from `appliesTo` and not read
 * off `requirement`, which never carries it.
 */

import { V1_COLUMNS } from '@ravifi/shared';
import { describe, expect, it } from 'vitest';

import {
  COLUMN_TABLE_MARKER,
  columnDetailMarkdown,
  columnTableMarkdown,
  requirementFor,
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

  it('derives Blank from appliesTo rather than from requirement', () => {
    // Every descriptor is 'required' or 'optional'; blankness lives in appliesTo alone.
    expect(V1_COLUMNS.every((column) => column.requirement !== 'blank')).toBe(true);

    const projectOnly = V1_COLUMNS.find((column) => column.name === 'project_name');
    const snapshotOnly = V1_COLUMNS.find((column) => column.name === 'weight_kg');
    const both = V1_COLUMNS.find((column) => column.name === 'format_version');

    expect(projectOnly && requirementFor(projectOnly, 'project')).toBe('Required');
    expect(projectOnly && requirementFor(projectOnly, 'snapshot')).toBe('Blank');
    expect(snapshotOnly && requirementFor(snapshotOnly, 'project')).toBe('Blank');
    expect(snapshotOnly && requirementFor(snapshotOnly, 'snapshot')).toBe('Optional');
    expect(both && requirementFor(both, 'project')).toBe('Required');
    expect(both && requirementFor(both, 'snapshot')).toBe('Required');
  });

  it('publishes a Blank cell for every column that applies to one record type', () => {
    const table = columnTableMarkdown();
    const blanks = table.split('\n').filter((row) => row.includes('Blank'));
    const oneSided = V1_COLUMNS.filter((column) => column.appliesTo !== 'both');
    expect(blanks).toHaveLength(oneSided.length);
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
    expect(result).toContain('| Column | Project row | Snapshot row |');
    expect(result.indexOf('before')).toBeLessThan(result.indexOf('| Column |'));
    expect(result.indexOf('| Column |')).toBeLessThan(result.indexOf('after'));
  });

  it('still publishes the columns when the marker has gone missing', () => {
    const result = withColumnTable('# Format\n\nProse with no marker.\n');
    expect(result).toContain('| Column | Project row | Snapshot row |');
  });
});
