/**
 * The heading of a snapshot view: what this page is, and one line of context under it.
 *
 * It exists so the create view, the edit view and the detail view put their title in the same
 * place, on the same measure, at the same size — the page below them differs, the top of the page
 * does not.
 */

import type { ReactElement, ReactNode } from 'react';
import styles from './SnapshotHeader.module.css';

export interface SnapshotHeaderProps {
  title: string;
  /** One quiet line under the title, or the day/date pair on the detail view. */
  children?: ReactNode;
  /** Owner actions, rendered under the title on a phone and beside it from --bp-md. */
  actions?: ReactNode;
}

export function SnapshotHeader({ title, children, actions }: SnapshotHeaderProps): ReactElement {
  return (
    <header className={styles.header}>
      <div className={styles.text}>
        <h1 className={styles.title}>{title}</h1>
        {children === undefined ? null : <div className={styles.lead}>{children}</div>}
      </div>
      {actions === undefined ? null : <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
