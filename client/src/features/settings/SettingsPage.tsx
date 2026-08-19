/**
 * The frame every `/settings/*` view is written inside.
 *
 * Settings is the calm part of the product: one column, one heading, a way back to the index, and
 * sections that name themselves. Keeping the chrome here means each view is only the thing it
 * actually does — a project form, a visibility toggle, an import — and that the five sections read
 * as one place rather than five pages that happen to share a URL prefix.
 */

import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeftIcon } from '../../ui';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import styles from './SettingsPage.module.css';

export interface SettingsPageProps {
  title: string;
  /** One or two sentences under the heading saying what this view decides. */
  lead?: ReactNode;
  children: ReactNode;
}

export function SettingsPage({ title, lead, children }: SettingsPageProps): ReactElement {
  useDocumentTitle(title);

  return (
    <div className={styles.page}>
      <p className={styles.back}>
        <Link className={styles.backLink} to="/settings">
          <ChevronLeftIcon size={16} />
          <span>All settings</span>
        </Link>
      </p>
      <header className={styles.header}>
        <h1>{title}</h1>
        {lead === undefined ? null : <div className={styles.lead}>{lead}</div>}
      </header>
      {children}
    </div>
  );
}

export interface SettingsSectionProps {
  /** Used as the section's `aria-labelledby` target, so the id must be unique on the page. */
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}

export function SettingsSection({
  id,
  title,
  description,
  children,
}: SettingsSectionProps): ReactElement {
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 className={styles.sectionTitle} id={id}>
        {title}
      </h2>
      {description === undefined ? null : <div className={styles.lead}>{description}</div>}
      {children}
    </section>
  );
}
