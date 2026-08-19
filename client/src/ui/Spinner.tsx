import type { ReactElement } from 'react';
import styles from './Spinner.module.css';
import { VisuallyHidden } from './VisuallyHidden';

export interface SpinnerProps {
  /** Announced by assistive technology; never drawn. Omit it when the spinner sits inside a
   *  control that already announces its own busy state (a loading Button, for example). */
  label?: string;
}

export function Spinner({ label }: SpinnerProps): ReactElement {
  if (label === undefined) {
    return <span className={styles.spinner} aria-hidden="true" />;
  }
  return (
    <span role="status" className={styles.wrapper}>
      <span className={styles.spinner} aria-hidden="true" />
      <VisuallyHidden>{label}</VisuallyHidden>
    </span>
  );
}
