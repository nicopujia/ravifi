import { describe, expect, it } from 'vitest';
import { computeDeltas, type SnapshotDto } from '@ravifi/shared';
import { deltaDirectionText, deltaValueText, filledMetrics } from './snapshotMetrics';

function snapshot(overrides: Partial<SnapshotDto> = {}): SnapshotDto {
  return {
    id: 'snapshot-1',
    date: '2026-01-01',
    weightKg: null,
    pullUps: null,
    pushUps: null,
    pistolSquatsLeft: null,
    pistolSquatsRight: null,
    runSeconds: null,
    notesMarkdown: null,
    photo: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('filledMetrics', () => {
  it('omits every blank metric rather than showing a zero or a dash', () => {
    expect(filledMetrics(snapshot())).toEqual([]);
    expect(filledMetrics(snapshot({ pullUps: 12 }))).toEqual([{ label: 'Pull-ups', value: '12' }]);
  });

  it('renders a tested zero, which is an observation and not a blank', () => {
    expect(filledMetrics(snapshot({ pistolSquatsLeft: 0 }))).toEqual([
      { label: 'Pistol squats, left', value: '0' },
    ]);
  });

  it('formats every value through the shared codecs, in the fixed metric order', () => {
    const items = filledMetrics(
      snapshot({
        weightKg: '82.40',
        pullUps: 12,
        pushUps: 40,
        pistolSquatsLeft: 3,
        pistolSquatsRight: 2,
        runSeconds: 270,
      }),
    );

    expect(items).toEqual([
      { label: 'Weight', value: '82.4 kg' },
      { label: 'Pull-ups', value: '12' },
      { label: 'Push-ups', value: '40' },
      { label: 'Pistol squats, left', value: '3' },
      { label: 'Pistol squats, right', value: '2' },
      { label: '1 km time', value: '4:30' },
    ]);
  });
});

describe('delta presentation', () => {
  const earlier = snapshot({ weightKg: '82.4', pullUps: 8, runSeconds: 300 });
  const later = snapshot({ id: 'snapshot-2', weightKg: '80.15', pullUps: 12, runSeconds: 270 });
  const deltas = computeDeltas(earlier, later);

  function delta(metric: string) {
    const found = deltas.find((candidate) => candidate.metric === metric);
    if (found === undefined) throw new Error(`no delta for ${metric}`);
    return found;
  }

  it('appends the unit only where the row label does not carry it', () => {
    expect(deltaValueText(delta('weightKg'))).toBe('-2.25 kg');
    expect(deltaValueText(delta('pullUps'))).toBe('+4');
    expect(deltaValueText(delta('runSeconds'))).toBe('-0:30');
  });

  it('says faster or slower for the run, where a lower number is the better result', () => {
    expect(deltaDirectionText(delta('runSeconds'))).toBe('faster');
    expect(
      deltaDirectionText(
        computeDeltas(snapshot({ runSeconds: 270 }), snapshot({ runSeconds: 300 }))[0]!,
      ),
    ).toBe('slower');
    expect(
      deltaDirectionText(
        computeDeltas(snapshot({ runSeconds: 270 }), snapshot({ runSeconds: 270 }))[0]!,
      ),
    ).toBe('no change');
  });

  it('backs the sign character up with a neutral word for the other metrics', () => {
    expect(deltaDirectionText(delta('weightKg'))).toBe('down');
    expect(deltaDirectionText(delta('pullUps'))).toBe('up');
  });
});
