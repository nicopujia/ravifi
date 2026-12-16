import type { CSSProperties, ReactElement } from 'react';
import styles from './DayRule.module.css';
import { cx } from './cx';

export interface DayRuleProps {
  /** The project length in days: the ruler runs from Day 1 to this day. */
  days: number;
  /** The project days to mark. */
  marks: readonly number[];
  /** Fills the stretch between the first and the last mark, for a pair being compared. */
  span?: boolean;
}

/** Where a day sits on the ruler, as a percentage of its length. */
function position(day: number, days: number): number {
  if (days <= 1) return 0;
  return Math.min(100, Math.max(0, ((day - 1) / (days - 1)) * 100));
}

/**
 * "Day 336 of 1000" drawn to scale. It is decoration on top of text that already says the same
 * thing, so it is hidden from assistive technology. It marks entries only: it never marks today and
 * never points out a gap, because Ravifi does not comment on days without a snapshot.
 */
export function DayRule({ days, marks, span = false }: DayRuleProps): ReactElement {
  const places = marks.map((day) => position(day, days));
  const from = Math.min(...places);
  const to = Math.max(...places);
  return (
    <div className={styles.rule} aria-hidden="true">
      {span && places.length > 1 ? (
        <span
          className={styles.span}
          style={{ '--from': `${String(from)}%`, '--to': `${String(to)}%` } as CSSProperties}
        />
      ) : null}
      {places.map((place, index) => (
        <span
          className={cx(styles.mark, place === to && styles.last)}
          key={`${String(place)}-${String(index)}`}
          style={{ '--at': `${String(place)}%` } as CSSProperties}
        />
      ))}
    </div>
  );
}
