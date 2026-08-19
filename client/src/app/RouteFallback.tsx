/**
 * What a route shows while its code chunk, or the query a guard depends on, is still arriving.
 *
 * It says "Loading" in text as well as showing the spinner, because a spinner alone tells a
 * screen-reader user nothing, and it keeps the same vertical position as the error and not-found
 * states so the page does not jump when one replaces another.
 */

import type { ReactElement } from 'react';
import { Spinner } from '../ui';
import styles from './StatusPanel.module.css';

export interface RouteFallbackProps {
  /** What is being waited for, in a few words. */
  label?: string;
}

export function RouteFallback({ label = 'Loading' }: RouteFallbackProps): ReactElement {
  return (
    <div className={styles.panel} role="status" aria-live="polite">
      <Spinner />
      <p className={styles.detail}>{label}…</p>
    </div>
  );
}

export default RouteFallback;
