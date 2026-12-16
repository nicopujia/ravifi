/**
 * The heading of a snapshot form: what this page is, and one line of context under it.
 *
 * It exists so the create view and the edit view put their title in the same place, on the same
 * grid as the form beneath it.
 */

import type { ReactElement, ReactNode } from 'react';
import styles from './SnapshotHeader.module.css';

export interface SnapshotHeaderProps {
  title: string;
  /** One quiet line under the title. */
  children?: ReactNode;
}

export function SnapshotHeader({ title, children }: SnapshotHeaderProps): ReactElement {
  return (
    <header className={styles.header}>
      <h1 className={styles.title}>{title}</h1>
      {children === undefined ? null : <div className={styles.lead}>{children}</div>}
    </header>
  );
}
