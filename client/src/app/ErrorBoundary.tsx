/**
 * The outermost render guard.
 *
 * A component that throws must not leave a blank page: React unmounts the whole tree, and without
 * a boundary the person is left with nothing to read and nothing to press. This states what
 * happened in plain text and offers the one action that can help — reloading — because a render
 * error is not something the app can recover from on its own.
 *
 * It never reports anywhere: there is no analytics and no third-party script in this product
 * (`architecture/10-security-and-privacy.md`). The message goes to the console for a developer.
 */

import { Component } from 'react';
import type { ErrorInfo, ReactElement, ReactNode } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { Banner, Button, LinkButton } from '../ui';
import styles from './StatusPanel.module.css';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function reloadPage(): void {
  window.location.reload();
}

function describe(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message;
  return 'No further detail is available.';
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('Ravifi failed to render.', error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;

    return (
      <div className={styles.panel}>
        <Banner kind="error" title="Ravifi could not display this page">
          <p>
            Something in the app failed while drawing this page. Nothing you had entered was sent to
            the server, and nothing was saved.
          </p>
        </Banner>
        <p className={styles.detail}>{describe(error)}</p>
        <div className={styles.actions}>
          <Button variant="primary" onClick={reloadPage}>
            Reload the page
          </Button>
        </div>
      </div>
    );
  }
}

/**
 * The router's `errorElement`: a route that threw while loading, or a URL the router itself
 * rejected. Rendered inside the router, so it can offer a link home.
 */
export function RouteErrorBoundary(): ReactElement {
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? `${String(error.status)} ${error.statusText}` : null;

  return (
    <div className={styles.panel}>
      <Banner kind="error" title="This page could not be loaded">
        <p>
          The app could not open this view. This is usually a connection problem or a version of the
          app that has just been replaced; reloading normally fixes it.
        </p>
      </Banner>
      <p className={styles.detail}>{status ?? describe(error)}</p>
      <div className={styles.actions}>
        <Button variant="primary" onClick={reloadPage}>
          Reload the page
        </Button>
        <LinkButton to="/timeline">Go to the timeline</LinkButton>
      </div>
    </div>
  );
}
