import type { ReactElement, ReactNode } from 'react';
import styles from './VisuallyHidden.module.css';

export function VisuallyHidden(p: { children: ReactNode }): ReactElement {
  return <span className={styles.hidden}>{p.children}</span>;
}
