import { describe, expect, it } from 'vitest';
import * as S from './index.js';

describe('barrel smoke', () => {
  it('exposes every contract symbol', () => {
    const required = [
      'MILESTONE_INTERVAL_DAYS','isValidDateString','parseDateString','formatDateString','toEpochDay',
      'fromEpochDay','addDays','compareDates','projectRange','projectDay','dateForProjectDay',
      'isWithinProject','milestoneDays','snapshotsOutsideRange',
      'weightKg','reps','runTime','isCanonicalWeight','addDecimal','subtractDecimal','compareDecimal',
      'formatSignedDecimal','formatSignedInteger','formatSignedDuration','formatWeightWithUnit','formatRunTime',
      'CONFLICT_POLICIES','QUERY_KEYS','CLIENT_HEADER','CLIENT_HEADER_VALUE','SESSION_COOKIE',
      'snapshotInputSchema','projectInputSchema','registrationSchema','signInSchema','passwordSchema',
      'usernameSchema','emailSchema','passwordResetRequestSchema','passwordResetConfirmSchema',
      'emailVerificationSchema','accountDeletionSchema','pushSubscriptionInputSchema',
      'pushSubscriptionPatchSchema','importConfirmSchema','normalizeUsername','normalizeEmail',
      'RESERVED_USERNAMES','USERNAME_PATTERN','issuesFromZodError',
      'sortNewestFirst','sortOldestFirst','orderComparisonSides','computeDeltas','buildChartSeries',
      'FORMAT_VERSION','V1_COLUMNS','V1_COLUMN_NAMES','serializeProjectRow','serializeSnapshotRow',
      'parseProjectRow','parseSnapshotRow','detectRecordType','photoPathForDate','resolveHeaders',
    ] as const;
    const missing = required.filter((name) => !(name in S));
    expect(missing).toEqual([]);
  });

  it('applies the project-calendar rule of functional/01 to the owner project', () => {
    // `functional/01` § Project calendar fixes the rule "last date = start + duration - 1".
    // Its illustrative bullet says Day 1000 is `2029-05-20`, which is one day off that rule;
    // the rule is normative, so Day 1000 of a 1000-day project starting 2026-08-24 is 2029-05-19.
    const project = { startDate: '2026-08-24', durationDays: 1000 };
    expect(S.projectRange(project)).toEqual({ firstDate: '2026-08-24', lastDate: '2029-05-19' });
    expect(S.dateForProjectDay(1000, project)).toBe('2029-05-19');
    expect(S.projectDay('2029-05-19', project)).toBe(1000);
    // 20 milestones, including Days 100, 500 and 1000 (`functional/05` § Schedule).
    const milestones = S.milestoneDays(1000);
    expect(milestones).toHaveLength(20);
    expect(milestones).toEqual(expect.arrayContaining([100, 500, 1000]));
  });

  it('keeps chart, delta and validation vocabularies in step', () => {
    const project = { startDate: '2026-08-24', durationDays: 1000 };
    const base = {
      photo: null,
      updatedAt: '2026-08-24T00:00:00.000Z',
      notesMarkdown: null,
      pushUps: null,
      pistolSquatsLeft: null,
      pistolSquatsRight: null,
    };
    const earlier: S.SnapshotDto = {
      ...base, id: 'a', date: '2026-08-24', weightKg: '82.4', pullUps: 0, runSeconds: 300,
    };
    const later: S.SnapshotDto = {
      ...base, id: 'b', date: '2026-10-12', weightKg: '80.15', pullUps: 3, runSeconds: 288,
    };
    expect(S.computeDeltas(earlier, later)).toEqual([
      { metric: 'weightKg', label: 'Weight', magnitude: '-2.25', sign: '-' },
      { metric: 'pullUps', label: 'Pull-ups', magnitude: '+3', sign: '+' },
      { metric: 'runSeconds', label: '1 km time', magnitude: '-0:12', sign: '-', direction: 'faster' },
    ]);

    const charts = S.buildChartSeries([later, earlier], project);
    expect(charts.map((chart) => chart.id)).toEqual([
      'weight', 'pull-ups', 'push-ups', 'pistol-squats', 'run-1km',
    ]);
    expect(charts.every((chart) => chart.xDomain[0] === 1 && chart.xDomain[1] === 1000)).toBe(true);
    // A tested zero is a real point; a blank metric produces none.
    expect(charts[1]?.series[0]?.points.map((point) => point.value)).toEqual([0, 3]);
    expect(charts[2]?.series[0]?.points).toEqual([]);

    const rejected = S.snapshotInputSchema.safeParse({
      date: '2026-08-24', weightKg: '0', pullUps: -1, pushUps: null,
      pistolSquatsLeft: null, pistolSquatsRight: null, runSeconds: 0, notesMarkdown: null,
    });
    expect(rejected.success).toBe(false);
    if (!rejected.success) {
      expect(S.issuesFromZodError(rejected.error)).toEqual({
        weightKg: 'weight_not_positive',
        pullUps: 'reps_negative',
        runSeconds: 'run_not_positive',
      });
    }
  });

  it('round-trips a snapshot row through the CSV codec', () => {
    const row = {
      date: '2026-09-12', weightKg: '82.4', pullUps: 0, pushUps: 45,
      pistolSquatsLeft: 6, pistolSquatsRight: null, runSeconds: 270,
      notesMarkdown: '**hi**', photoFile: S.photoPathForDate('2026-09-12'),
    };
    const record = S.serializeSnapshotRow(row);
    expect(S.detectRecordType(record)).toBe('snapshot');
    expect(S.resolveHeaders(Object.keys(record))).toEqual({ ok: true });
    const parsed = S.parseSnapshotRow(record);
    expect(parsed).toEqual({ ok: true, value: row });
  });
});
