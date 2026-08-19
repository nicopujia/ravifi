import type { ReactElement } from 'react';
import styles from './Stat.module.css';
import { cx } from './cx';

export interface StatProps {
  label: string;
  /** Already formatted by a `@ravifi/shared` codec. The kit never formats a measurement. */
  value: string;
  hint?: string;
}

export interface StatListProps {
  items: StatProps[];
  dense?: boolean;
}

/** A single measurement, outside a list. */
export function Stat({ label, value, hint }: StatProps): ReactElement {
  return (
    <div className={styles.stat}>
      <p className={styles.label}>{label}</p>
      <p className={styles.value}>{value}</p>
      {hint === undefined ? null : <p className={styles.hint}>{hint}</p>}
    </div>
  );
}

/**
 * Filled measurements only. A blank metric is OMITTED by the caller — this component never
 * invents a dash, a zero or a placeholder for a value that was never recorded.
 */
export function StatList({ items, dense = false }: StatListProps): ReactElement {
  return (
    <dl className={cx(styles.list, dense && styles.dense)}>
      {items.map((item) => (
        <div className={styles.stat} key={item.label}>
          <dt className={styles.label}>{item.label}</dt>
          <dd className={styles.value}>{item.value}</dd>
          {item.hint === undefined ? null : <dd className={styles.hint}>{item.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}
