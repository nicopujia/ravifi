import type { ReactElement, ReactNode } from 'react';
import styles from './EmptyState.module.css';

export interface EmptyStateProps {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** How many empty print frames to draw above the words, where photographs would be. */
  frames?: 2 | 3;
}

/** "Nothing here yet" is a state, not a failure: it is stated calmly and offers the one action
 *  that would change it. */
export function EmptyState({ title, children, action, frames }: EmptyStateProps): ReactElement {
  return (
    <div className={styles.empty}>
      {frames === undefined ? null : (
        <div className={styles.frames} aria-hidden="true">
          {Array.from({ length: frames }, (_, index) => (
            <span className={styles.frame} key={index} />
          ))}
        </div>
      )}
      <p className={styles.title}>{title}</p>
      {children === undefined ? null : <div className={styles.body}>{children}</div>}
      {action === undefined ? null : <div className={styles.action}>{action}</div>}
    </div>
  );
}
