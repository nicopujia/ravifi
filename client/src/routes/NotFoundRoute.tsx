/**
 * The calm not-found page.
 *
 * The server answers every unknown path with the SPA shell, so this is what an old link, a typo or
 * a username that no longer exists arrives at. It says what happened once, without apology or
 * alarm, and offers the two places worth going.
 */

import type { ReactElement } from 'react';
import { useLocation } from 'react-router-dom';
import { EmptyState, LinkButton } from '../ui';
import { useDocumentTitle } from '../app/useDocumentTitle';
import styles from '../app/StatusPanel.module.css';

export default function NotFoundRoute(): ReactElement {
  const location = useLocation();
  useDocumentTitle('Page not found');

  return (
    <div className={styles.panel}>
      <EmptyState
        title="This page does not exist"
        action={
          <div className={styles.actions}>
            <LinkButton to="/timeline" variant="primary">
              Go to your timeline
            </LinkButton>
            <LinkButton to="/">Go to the start page</LinkButton>
          </div>
        }
      >
        <p>
          Nothing is served at <code>{location.pathname}</code>. A public profile that has been made
          private, or a username that has changed, also lands here.
        </p>
      </EmptyState>
    </div>
  );
}
