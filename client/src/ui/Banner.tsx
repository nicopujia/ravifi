import type { ReactElement, ReactNode } from 'react';
import styles from './Banner.module.css';
import { cx } from './cx';
import { CheckIcon, InfoIcon, OfflineIcon, WarningIcon } from './icons';

export type BannerKind = 'info' | 'warning' | 'error' | 'offline' | 'success';

export interface BannerProps {
  kind: BannerKind;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}

const KIND_LABEL: Record<BannerKind, string> = {
  info: 'Note',
  warning: 'Warning',
  error: 'Error',
  offline: 'Offline',
  success: 'Success',
};

function kindIcon(kind: BannerKind): ReactElement {
  if (kind === 'offline') return <OfflineIcon />;
  if (kind === 'info') return <InfoIcon />;
  if (kind === 'success') return <CheckIcon />;
  return <WarningIcon />;
}

/** Every kind states itself in text — "Offline", "Error" — so the meaning survives a monochrome
 *  screen, a colour-blind reader and a screen reader alike. */
export function Banner({ kind, title, children, action }: BannerProps): ReactElement {
  return (
    <div
      className={cx(styles.banner, styles[kind], action !== undefined && styles.withAction)}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      <span className={styles.icon}>{kindIcon(kind)}</span>
      <div className={styles.content}>
        <p className={styles.kind}>{KIND_LABEL[kind]}</p>
        {title === undefined ? null : <p className={styles.title}>{title}</p>}
        <div className={styles.message}>{children}</div>
      </div>
      {action === undefined ? null : <div className={styles.action}>{action}</div>}
    </div>
  );
}
