import { describe, expect, it } from 'vitest';
import type { ProjectDto, SnapshotDto, SnapshotInput } from '@ravifi/shared';
import {
  buildSnapshotFormData,
  conflictingSnapshot,
  deepLinkSnapshotDate,
  formValuesForNewSnapshot,
  formValuesForSnapshot,
  initialSnapshotDate,
  snapshotForDate,
  todayLocalDate,
  valuesEqual,
} from './form-state';

const project: ProjectDto = {
  id: 'p1',
  name: 'A thousand days',
  startDate: '2026-01-01',
  durationDays: 1000,
  firstDate: '2026-01-01',
  lastDate: '2028-09-26',
};

function snapshot(overrides: Partial<SnapshotDto>): SnapshotDto {
  return {
    id: 's1',
    date: '2026-02-01',
    weightKg: null,
    pullUps: null,
    pushUps: null,
    pistolSquatsLeft: null,
    pistolSquatsRight: null,
    runSeconds: null,
    notesMarkdown: null,
    photo: null,
    updatedAt: '2026-02-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('todayLocalDate', () => {
  it('formats the local calendar day, not a UTC instant', () => {
    // 23:30 local on the 5th is still the 5th, whatever the offset does to the ISO string.
    const local = new Date(2026, 1, 5, 23, 30, 0);
    expect(todayLocalDate(local)).toBe('2026-02-05');
  });

  it('zero-pads month and day', () => {
    expect(todayLocalDate(new Date(2026, 0, 9, 12))).toBe('2026-01-09');
  });
});

describe('initialSnapshotDate', () => {
  it('uses today when today is inside the project', () => {
    expect(initialSnapshotDate(project, '2026-06-15')).toBe('2026-06-15');
  });

  it('uses Day 1 when today precedes the project', () => {
    expect(initialSnapshotDate(project, '2025-12-31')).toBe('2026-01-01');
  });

  it('uses the last day when today follows the project', () => {
    expect(initialSnapshotDate(project, '2030-01-01')).toBe('2028-09-26');
  });
});

describe('deepLinkSnapshotDate', () => {
  // `functional/05` § Snapshot-independent ritual: activating the notification opens Ravifi at the
  // MILESTONE date's snapshot flow. Push delivery may be delayed and a notification can sit in the
  // tray for days, so the date in the link — not today — is what the flow opens on.
  it('accepts a milestone date inside the project', () => {
    expect(deepLinkSnapshotDate(project, '2026-04-10')).toBe('2026-04-10');
    expect(deepLinkSnapshotDate(project, project.firstDate)).toBe(project.firstDate);
    expect(deepLinkSnapshotDate(project, project.lastDate)).toBe(project.lastDate);
  });

  it('ignores a missing, malformed or out-of-project date rather than trusting the URL', () => {
    expect(deepLinkSnapshotDate(project, null)).toBeNull();
    expect(deepLinkSnapshotDate(project, '')).toBeNull();
    expect(deepLinkSnapshotDate(project, 'tomorrow')).toBeNull();
    expect(deepLinkSnapshotDate(project, '2026-02-30')).toBeNull();
    expect(deepLinkSnapshotDate(project, '2025-12-31')).toBeNull();
    expect(deepLinkSnapshotDate(project, '2028-09-27')).toBeNull();
  });
});

describe('formValuesForSnapshot', () => {
  it('keeps a tested zero and leaves an untested metric blank', () => {
    const values = formValuesForSnapshot(snapshot({ pullUps: 0, pushUps: null }));
    expect(values.pullUps).toBe('0');
    expect(values.pushUps).toBe('');
  });

  it('renders the run time as m:ss and the weight as its canonical text', () => {
    const values = formValuesForSnapshot(snapshot({ runSeconds: 270, weightKg: '82.4' }));
    expect(values.runSeconds).toBe('4:30');
    expect(values.weightKg).toBe('82.4');
  });

  it('round-trips the Markdown source unchanged', () => {
    const source = '# Heading\n\n- one\n- two\n';
    expect(formValuesForSnapshot(snapshot({ notesMarkdown: source })).notesMarkdown).toBe(source);
  });
});

describe('valuesEqual', () => {
  it('is true for the untouched form and false after any single change', () => {
    const pristine = formValuesForNewSnapshot('2026-02-01');
    expect(valuesEqual(pristine, { ...pristine })).toBe(true);
    expect(valuesEqual(pristine, { ...pristine, pullUps: '0' })).toBe(false);
    expect(valuesEqual(pristine, { ...pristine, notesMarkdown: ' ' })).toBe(false);
  });
});

describe('conflictingSnapshot', () => {
  const existing = snapshot({ id: 'a', date: '2026-02-01' });
  const other = snapshot({ id: 'b', date: '2026-03-01' });

  it('reports the occupant of a taken date', () => {
    expect(conflictingSnapshot([existing, other], '2026-03-01', 'a')?.id).toBe('b');
  });

  it('never reports the snapshot being edited against its own date', () => {
    expect(conflictingSnapshot([existing, other], '2026-02-01', 'a')).toBeNull();
  });

  it('reports nothing for a free date', () => {
    expect(conflictingSnapshot([existing, other], '2026-04-01', null)).toBeNull();
    expect(snapshotForDate([existing, other], '2026-04-01')).toBeNull();
  });
});

describe('buildSnapshotFormData', () => {
  const input: SnapshotInput = {
    date: '2026-02-01',
    weightKg: '82.4',
    pullUps: 0,
    pushUps: null,
    pistolSquatsLeft: null,
    pistolSquatsRight: null,
    runSeconds: 270,
    notesMarkdown: null,
  };

  it('carries the payload as JSON and the photo as a file part', () => {
    const form = buildSnapshotFormData(input, new Blob(['bytes'], { type: 'image/jpeg' }));
    expect(JSON.parse(String(form.get('payload')))).toEqual(input);
    expect(form.get('photo')).toBeInstanceOf(File);
  });

  it('omits the photo part when no new photo was chosen', () => {
    const form = buildSnapshotFormData(input, null);
    expect(form.has('photo')).toBe(false);
  });
});
