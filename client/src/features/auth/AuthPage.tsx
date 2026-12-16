/**
 * The shape every auth route shares: a heading, one short explanation of what this page does, the
 * form or the state, and a footer of the other places you can go from here.
 *
 * It is layout only. No route's behaviour lives here, and the footer links are ordinary links
 * rather than buttons, because moving between sign-in, registration and recovery is navigation.
 */

import type { FocusEvent, FormEvent, ReactElement, ReactNode } from 'react';
import { Banner } from '../../ui';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import styles from './AuthPage.module.css';

export interface AuthPageProps {
  /** Both the page heading and the browser-tab title. */
  title: string;
  intro?: ReactNode;
  /** The one message about the request as a whole, already turned into a sentence. */
  error?: string | null;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthPage({ title, intro, error, children, footer }: AuthPageProps): ReactElement {
  useDocumentTitle(title);

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <h1 className={styles.title}>{title}</h1>
        {intro === undefined ? null : <p className={styles.intro}>{intro}</p>}
      </div>

      {error === undefined || error === null ? null : (
        <Banner kind="error">
          <p>{error}</p>
        </Banner>
      )}

      {children}

      {footer === undefined ? null : <div className={styles.footer}>{footer}</div>}
    </div>
  );
}

/**
 * The `<form>` every auth route submits: a column of fields, then the actions.
 *
 * `noValidate` hands validation to the shared zod schema, so the browser cannot answer with its own
 * wording for a rule Ravifi states differently.
 *
 * Blur validation is wired once here rather than per input: React's blur event bubbles, so the form
 * sees every control the user leaves and reports it by the control's `id`, which the auth routes
 * set to the field name the schema uses.
 */
export function AuthForm(props: {
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  onFieldBlur?: (field: string) => void;
  children: ReactNode;
  actions: ReactNode;
}): ReactElement {
  const { onFieldBlur } = props;

  function handleBlur(event: FocusEvent<HTMLFormElement>): void {
    if (onFieldBlur === undefined) return;
    // The event bubbles from the control the user left, not from the form itself.
    const control: HTMLElement = event.target;
    if (control.id !== '') onFieldBlur(control.id);
  }

  return (
    <form className={styles.form} onSubmit={props.onSubmit} onBlur={handleBlur} noValidate>
      {props.children}
      <div className={styles.actions}>{props.actions}</div>
    </form>
  );
}

export const authStyles = styles;
