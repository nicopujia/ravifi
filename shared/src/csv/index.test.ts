import { describe, expect, it } from 'vitest';

import {
  FORMAT_VERSION,
  V1_COLUMNS,
  V1_COLUMN_NAMES,
  detectRecordType,
  parseProjectRow,
  parseSnapshotRow,
  photoPathForDate,
  resolveHeaders,
  serializeProjectRow,
  serializeSnapshotRow,
  type CsvProjectRow,
  type CsvSnapshotRow,
  type RowIssue,
  type RowParseResult,
} from './index.js';

/** The fourteen names of `functional/07-import-export.md` § Version 1 CSV schema, in export order. */
const EXPECTED_COLUMN_NAMES = [
  'format_version',
  'record_type',
  'project_name',
  'project_start_date',
  'project_duration_days',
  'snapshot_date',
  'weight_kg',
  'pull_ups',
  'push_ups',
  'pistol_squats_left',
  'pistol_squats_right',
  'run_1km_time',
  'notes_markdown',
  'photo_file',
];

const projectRow: CsvProjectRow = {
  projectName: 'The 1000-Day Project',
  startDate: '2026-08-24',
  durationDays: 1000,
};

const fullSnapshot: CsvSnapshotRow = {
  date: '2026-09-12',
  weightKg: '82.4',
  pullUps: 12,
  pushUps: 45,
  pistolSquatsLeft: 6,
  pistolSquatsRight: 5,
  runSeconds: 270,
  notesMarkdown: 'Felt strong, "solid" set\nsecond line',
  photoFile: 'photos/2026-09-12.jpg',
};

const blankSnapshot: CsvSnapshotRow = {
  date: '2026-09-13',
  weightKg: null,
  pullUps: null,
  pushUps: null,
  pistolSquatsLeft: null,
  pistolSquatsRight: null,
  runSeconds: null,
  notesMarkdown: null,
  photoFile: null,
};

function expectValue<T>(result: RowParseResult<T>): T {
  if (!result.ok) throw new Error(`expected a valid row, got ${JSON.stringify(result.issues)}`);
  return result.value;
}

function expectIssues<T>(result: RowParseResult<T>): RowIssue[] {
  if (result.ok) throw new Error(`expected an invalid row, got ${JSON.stringify(result.value)}`);
  return result.issues;
}

function codesOf(issues: RowIssue[]): string[] {
  return issues.map((issue) => issue.code);
}

function withOverrides(
  base: Record<string, string>,
  overrides: Record<string, string>,
): Record<string, string> {
  return { ...base, ...overrides };
}

describe('V1_COLUMNS', () => {
  it('lists the fourteen column names in export order', () => {
    expect(V1_COLUMN_NAMES).toEqual(EXPECTED_COLUMN_NAMES);
    expect(V1_COLUMNS.map((column) => column.name)).toEqual(EXPECTED_COLUMN_NAMES);
  });

  it('carries documentation copy for every column', () => {
    for (const column of V1_COLUMNS) {
      expect(column.description.length).toBeGreaterThan(0);
      expect(column.serialization.length).toBeGreaterThan(0);
      expect(['project', 'snapshot', 'both']).toContain(column.appliesTo);
      expect(['required', 'optional', 'blank']).toContain(column.requirement);
    }
  });

  it('applies the version and type columns to both record types', () => {
    const both = V1_COLUMNS.filter((column) => column.appliesTo === 'both').map((c) => c.name);
    expect(both).toEqual(['format_version', 'record_type']);
  });

  it('fixes the format version at 1', () => {
    expect(FORMAT_VERSION).toBe('1');
  });
});

describe('resolveHeaders', () => {
  it('accepts a shuffled header list carrying an unknown extra column', () => {
    const shuffled = [...EXPECTED_COLUMN_NAMES].reverse();
    expect(resolveHeaders([...shuffled, 'exported_by'])).toEqual({ ok: true });
  });

  it('rejects a missing column and names it', () => {
    const headers = EXPECTED_COLUMN_NAMES.filter((name) => name !== 'run_1km_time');
    expect(resolveHeaders(headers)).toEqual({
      ok: false,
      code: 'headers_missing',
      details: ['run_1km_time'],
    });
  });

  it('rejects a duplicated column and names it', () => {
    expect(resolveHeaders([...EXPECTED_COLUMN_NAMES, 'weight_kg'])).toEqual({
      ok: false,
      code: 'headers_duplicated',
      details: ['weight_kg'],
    });
  });

  it('rejects an empty header list with every column missing', () => {
    expect(resolveHeaders([])).toEqual({
      ok: false,
      code: 'headers_missing',
      details: EXPECTED_COLUMN_NAMES,
    });
  });
});

describe('detectRecordType', () => {
  it('reads both defined record types', () => {
    expect(detectRecordType(serializeProjectRow(projectRow))).toBe('project');
    expect(detectRecordType(serializeSnapshotRow(fullSnapshot))).toBe('snapshot');
  });

  it('returns null for anything else', () => {
    expect(detectRecordType({ record_type: 'measurement' })).toBeNull();
    expect(detectRecordType({ record_type: '' })).toBeNull();
    expect(detectRecordType({})).toBeNull();
  });
});

describe('photoPathForDate', () => {
  it('builds the archive path of an exported photo', () => {
    expect(photoPathForDate('2026-08-24')).toBe('photos/2026-08-24.jpg');
  });

  it('refuses a value that is not a calendar date', () => {
    expect(() => photoPathForDate('24-08-2026')).toThrow(RangeError);
  });
});

describe('project row round trip', () => {
  it('serializes every column and leaves snapshot columns blank', () => {
    const record = serializeProjectRow(projectRow);
    expect(Object.keys(record)).toEqual(EXPECTED_COLUMN_NAMES);
    expect(record).toMatchObject({
      format_version: '1',
      record_type: 'project',
      project_name: 'The 1000-Day Project',
      project_start_date: '2026-08-24',
      project_duration_days: '1000',
      snapshot_date: '',
      weight_kg: '',
      photo_file: '',
    });
  });

  it('parses back to the same row', () => {
    expect(expectValue(parseProjectRow(serializeProjectRow(projectRow)))).toEqual(projectRow);
  });
});

describe('parseProjectRow', () => {
  const valid = serializeProjectRow(projectRow);

  it('rejects an unsupported format version', () => {
    const issues = expectIssues(parseProjectRow(withOverrides(valid, { format_version: '2' })));
    expect(issues).toContainEqual({ field: 'formatVersion', code: 'format_version_unsupported' });
  });

  it('rejects a row typed as something else', () => {
    const issues = expectIssues(parseProjectRow(withOverrides(valid, { record_type: 'snapshot' })));
    expect(codesOf(issues)).toContain('record_type_unknown');
  });

  it('requires a nonblank name and trims it', () => {
    expect(codesOf(expectIssues(parseProjectRow(withOverrides(valid, { project_name: '   ' })))))
      .toContain('project_name_required');
    const trimmed = expectValue(parseProjectRow(withOverrides(valid, { project_name: '  Cut  ' })));
    expect(trimmed.projectName).toBe('Cut');
  });

  it('requires an ISO start date', () => {
    for (const value of ['', '24/08/2026', '2026-13-01', '2026-02-30']) {
      const issues = expectIssues(parseProjectRow(withOverrides(valid, { project_start_date: value })));
      expect(codesOf(issues)).toContain('project_start_date_invalid');
    }
  });

  it('requires a positive whole duration', () => {
    for (const value of ['', '0', '-5', '12.5', '1e3', '  ']) {
      const issues = expectIssues(
        parseProjectRow(withOverrides(valid, { project_duration_days: value })),
      );
      expect(codesOf(issues)).toContain('project_duration_invalid');
    }
    expect(
      expectValue(parseProjectRow(withOverrides(valid, { project_duration_days: '1' }))).durationDays,
    ).toBe(1);
  });

  it('rejects a duration whose last day leaves the representable calendar', () => {
    // `functional/07` § Project-row validation makes an invalid project row a FILE-LEVEL error.
    // A duration like this passes "positive whole number" and still describes a project whose
    // range cannot be computed, so it has to be an issue here rather than a crash in the preview.
    const issues = expectIssues(
      parseProjectRow(withOverrides(valid, { project_duration_days: '99999999' })),
    );
    expect(codesOf(issues)).toContain('project_duration_invalid');

    const late = expectIssues(
      parseProjectRow(
        withOverrides(valid, { project_start_date: '9999-12-31', project_duration_days: '2' }),
      ),
    );
    expect(codesOf(late)).toContain('project_duration_invalid');
  });

  it('rejects a project row that carries snapshot data', () => {
    const issues = expectIssues(
      parseProjectRow(withOverrides(valid, { snapshot_date: '2026-09-12', pull_ups: '4' })),
    );
    expect(issues).toContainEqual({ field: 'date', code: 'snapshot_columns_not_blank' });
    expect(issues).toContainEqual({ field: 'pullUps', code: 'snapshot_columns_not_blank' });
  });

  it('collects every issue instead of stopping at the first', () => {
    const issues = expectIssues(
      parseProjectRow({
        format_version: '9',
        record_type: 'project',
        project_name: '',
        project_start_date: 'nope',
        project_duration_days: '0',
      }),
    );
    expect(codesOf(issues)).toEqual([
      'format_version_unsupported',
      'project_name_required',
      'project_start_date_invalid',
      'project_duration_invalid',
    ]);
  });
});

describe('snapshot row round trip', () => {
  it('serializes every filled field', () => {
    const record = serializeSnapshotRow(fullSnapshot);
    expect(Object.keys(record)).toEqual(EXPECTED_COLUMN_NAMES);
    expect(record).toEqual({
      format_version: '1',
      record_type: 'snapshot',
      project_name: '',
      project_start_date: '',
      project_duration_days: '',
      snapshot_date: '2026-09-12',
      weight_kg: '82.4',
      pull_ups: '12',
      push_ups: '45',
      pistol_squats_left: '6',
      pistol_squats_right: '5',
      run_1km_time: '4:30',
      notes_markdown: 'Felt strong, "solid" set\nsecond line',
      photo_file: 'photos/2026-09-12.jpg',
    });
  });

  it('parses back to the same row, Markdown source included', () => {
    const parsed = expectValue(parseSnapshotRow(serializeSnapshotRow(fullSnapshot)));
    expect(parsed).toEqual(fullSnapshot);
    // The record value keeps the comma, the double quote and the newline verbatim;
    // quoting them is the CSV writer's job, not this module's.
    expect(parsed.notesMarkdown).toBe('Felt strong, "solid" set\nsecond line');
  });

  it('round-trips a row with no metrics, no notes and no photo', () => {
    const record = serializeSnapshotRow(blankSnapshot);
    expect(record.weight_kg).toBe('');
    expect(record.notes_markdown).toBe('');
    expect(record.photo_file).toBe('');
    expect(expectValue(parseSnapshotRow(record))).toEqual(blankSnapshot);
  });

  it('keeps a tested zero as 0 rather than turning it into a blank', () => {
    const zeroed: CsvSnapshotRow = {
      ...blankSnapshot,
      pullUps: 0,
      pushUps: 0,
      pistolSquatsLeft: 0,
      pistolSquatsRight: 0,
    };
    const record = serializeSnapshotRow(zeroed);
    expect(record.pull_ups).toBe('0');
    expect(record.pistol_squats_right).toBe('0');

    const parsed = expectValue(parseSnapshotRow(record));
    expect(parsed.pullUps).toBe(0);
    expect(parsed.pushUps).toBe(0);
    expect(parsed.pistolSquatsLeft).toBe(0);
    expect(parsed.pistolSquatsRight).toBe(0);
    expect(parsed.pullUps).not.toBeNull();
    expect(parsed.weightKg).toBeNull();
  });
});

describe('parseSnapshotRow', () => {
  const valid = serializeSnapshotRow(fullSnapshot);

  it('rejects an unsupported format version', () => {
    const issues = expectIssues(parseSnapshotRow(withOverrides(valid, { format_version: '2' })));
    expect(issues).toContainEqual({ field: 'formatVersion', code: 'format_version_unsupported' });
  });

  it('rejects a row typed as something else', () => {
    const issues = expectIssues(parseSnapshotRow(withOverrides(valid, { record_type: 'workout' })));
    expect(codesOf(issues)).toContain('record_type_unknown');
  });

  it('rejects a snapshot row that fills a project column', () => {
    const issues = expectIssues(
      parseSnapshotRow(withOverrides(valid, { project_name: 'The 1000-Day Project' })),
    );
    expect(issues).toContainEqual({ field: 'name', code: 'project_columns_not_blank' });
  });

  it('rejects every filled project column, not just the first', () => {
    const issues = expectIssues(
      parseSnapshotRow(
        withOverrides(valid, {
          project_name: 'X',
          project_start_date: '2026-08-24',
          project_duration_days: '1000',
        }),
      ),
    );
    expect(codesOf(issues)).toEqual([
      'project_columns_not_blank',
      'project_columns_not_blank',
      'project_columns_not_blank',
    ]);
  });

  it('requires a valid snapshot date', () => {
    for (const value of ['', '2026-9-12', '2026-02-30', 'yesterday']) {
      const issues = expectIssues(parseSnapshotRow(withOverrides(valid, { snapshot_date: value })));
      expect(issues).toContainEqual({ field: 'date', code: 'snapshot_date_invalid' });
    }
  });

  it('reports metric issues against the API field names', () => {
    const issues = expectIssues(
      parseSnapshotRow(
        withOverrides(valid, {
          weight_kg: '0',
          pull_ups: '-1',
          push_ups: '4.5',
          pistol_squats_left: '20000',
          pistol_squats_right: 'six',
        }),
      ),
    );
    expect(issues).toEqual([
      { field: 'weightKg', code: 'weight_not_positive' },
      { field: 'pullUps', code: 'reps_negative' },
      { field: 'pushUps', code: 'reps_invalid_format' },
      { field: 'pistolSquatsLeft', code: 'reps_too_large' },
      { field: 'pistolSquatsRight', code: 'reps_invalid_format' },
    ]);
  });

  it('rejects an invalid run time', () => {
    const cases: [string, string][] = [
      ['4:5', 'run_invalid_format'],
      ['4.30', 'run_invalid_format'],
      ['4:75', 'run_seconds_out_of_range'],
      ['0:00', 'run_not_positive'],
      ['1000:00', 'run_too_large'],
    ];
    for (const [value, code] of cases) {
      const issues = expectIssues(parseSnapshotRow(withOverrides(valid, { run_1km_time: value })));
      expect(issues).toEqual([{ field: 'runSeconds', code }]);
    }
  });

  it('canonicalises weight text on the way in', () => {
    const parsed = expectValue(parseSnapshotRow(withOverrides(valid, { weight_kg: ' 82.40 ' })));
    expect(parsed.weightKg).toBe('82.4');
  });

  it('trims the photo reference and treats an empty one as no photo', () => {
    expect(
      expectValue(parseSnapshotRow(withOverrides(valid, { photo_file: '  photos/2026-09-12.jpg ' })))
        .photoFile,
    ).toBe('photos/2026-09-12.jpg');
    expect(expectValue(parseSnapshotRow(withOverrides(valid, { photo_file: '' }))).photoFile).toBeNull();
  });

  it('accepts an unknown extra column and ignores it', () => {
    const parsed = expectValue(
      parseSnapshotRow(withOverrides(valid, { exported_by: 'some other tool' })),
    );
    expect(parsed).toEqual(fullSnapshot);
  });

  it('does not range-check the date or resolve the photo', () => {
    const parsed = expectValue(
      parseSnapshotRow(
        withOverrides(valid, { snapshot_date: '1999-01-01', photo_file: '../secrets.jpg' }),
      ),
    );
    expect(parsed.date).toBe('1999-01-01');
    expect(parsed.photoFile).toBe('../secrets.jpg');
  });
});
