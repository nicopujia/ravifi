/**
 * The picture on the landing page: what two snapshots side by side look like in Ravifi.
 *
 * The figures are drawn, not photographed, and the numbers are invented; the caption says both. The
 * ruler between them is the same component the app uses.
 */

import type { ReactElement } from 'react';
import { DayRule } from '../../ui';
import styles from './LandingExample.module.css';

const DAYS = 1000;
const EARLIER_DAY = 1;
const LATER_DAY = 336;

const ROWS = [
  { label: 'Weight', earlier: '74.9 kg', change: '+4.3 kg', later: '79.2 kg' },
  { label: 'Pull-ups', earlier: '4', change: '+10', later: '14' },
  { label: '1 km time', earlier: '5:42', change: '-1:01 faster', later: '4:41' },
];

/** A plain standing figure. `build` widens the shoulders and narrows the waist a little. */
function Figure({ build }: { build: number }): ReactElement {
  const shoulder = 20 + build * 3;
  const waist = 14.5 - build * 1.5;
  const side = (s: 1 | -1): string => {
    const x = (value: number): number => 60 + s * value;
    return [
      `M 60 37 L ${String(x(4))} 37 C ${String(x(5))} 41 ${String(x(shoulder))} 40 ${String(x(shoulder))} 49`,
      `C ${String(x(shoulder + 5))} 60 ${String(x(shoulder + 6))} 72 ${String(x(shoulder + 6))} 89`,
      `L ${String(x(shoulder + 1))} 89 C ${String(x(shoulder))} 76 ${String(x(shoulder - 1))} 68 ${String(x(shoulder - 4))} 60`,
      `C ${String(x(waist + 1))} 70 ${String(x(waist))} 76 ${String(x(waist + 1))} 86`,
      `C ${String(x(17))} 104 ${String(x(13))} 118 ${String(x(12.5))} 128 C ${String(x(13))} 138 ${String(x(9))} 146 ${String(x(9))} 152`,
      `L ${String(x(4))} 152 C ${String(x(3))} 138 ${String(x(3))} 122 60 98 Z`,
    ].join(' ');
  };
  return (
    <svg className={styles.figure} viewBox="0 0 120 160" aria-hidden="true">
      <ellipse cx="60" cy="24" rx="7" ry="9.5" />
      <path d="M 57 30 h 6 v 9 h -6 Z" />
      <path d={side(1)} />
      <path d={side(-1)} />
    </svg>
  );
}

export function LandingExample(): ReactElement {
  return (
    <figure className={styles.example}>
      <div className={styles.pair}>
        <div className={styles.print}>
          <Figure build={0} />
        </div>
        <div className={styles.print}>
          <Figure build={1} />
        </div>
        <p className={styles.day}>Day {EARLIER_DAY}</p>
        <p className={styles.day}>Day {LATER_DAY}</p>
      </div>
      <DayRule days={DAYS} marks={[EARLIER_DAY, LATER_DAY]} span />
      <dl className={styles.rows}>
        {ROWS.map((row) => (
          <div className={styles.row} key={row.label}>
            <dt className={styles.label}>{row.label}</dt>
            <dd className={styles.value}>{row.earlier}</dd>
            <dd className={styles.change}>{row.change}</dd>
            <dd className={styles.value}>{row.later}</dd>
          </div>
        ))}
      </dl>
      <figcaption className={styles.caption}>
        A comparison of two snapshots. The figures are drawings and the numbers are invented.
      </figcaption>
    </figure>
  );
}
