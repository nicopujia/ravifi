import type { ReactElement, ReactNode } from 'react';
import styles from './Field.module.css';
import { cx } from './cx';
import { VisuallyHidden } from './VisuallyHidden';
import { WarningIcon } from './icons';

export type FieldLayout = 'stack' | 'row';

export interface FieldProps {
  /** The id of the control this label points at. Hint and error ids are derived from it. */
  htmlFor: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  /** `row` puts the label and hint beside a short control, for a list of similar entries. */
  layout?: FieldLayout;
  children: ReactNode;
}

/** The id of the hint paragraph for a control, used by the control's `aria-describedby`. */
export function hintId(controlId: string): string {
  return `${controlId}-hint`;
}

/** The id of the error paragraph for a control, used by the control's `aria-describedby`. */
export function errorId(controlId: string): string {
  return `${controlId}-error`;
}

/** Builds the `aria-describedby` value for a control from whichever descriptions are present. */
export function describedBy(
  controlId: string,
  parts: { hint?: unknown; error?: unknown; extra?: readonly string[] },
): string | undefined {
  const ids: string[] = [];
  if (parts.hint !== undefined && parts.hint !== null && parts.hint !== '') ids.push(hintId(controlId));
  if (typeof parts.error === 'string' && parts.error.length > 0) ids.push(errorId(controlId));
  for (const extra of parts.extra ?? []) ids.push(extra);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

/**
 * Label, control, hint, error — in that order, always as text. The control itself owns
 * `aria-describedby` and `aria-invalid`; this component owns the ids they point at.
 */
export function Field({
  htmlFor,
  label,
  hint,
  error,
  required = false,
  layout = 'stack',
  children,
}: FieldProps): ReactElement {
  return (
    <div className={cx(styles.field, layout === 'row' && styles.row)}>
      <label className={styles.label} htmlFor={htmlFor}>
        {label}
        {required ? <span className={styles.requirement}> (required)</span> : null}
      </label>
      <div className={styles.control}>{children}</div>
      {hint !== undefined && hint !== null && hint !== '' ? (
        <p className={styles.hint} id={hintId(htmlFor)}>
          {hint}
        </p>
      ) : null}
      {error !== undefined && error.length > 0 ? (
        <p className={styles.error} id={errorId(htmlFor)}>
          <WarningIcon size={16} className={styles.errorIcon} />
          <span>
            <VisuallyHidden>Error: </VisuallyHidden>
            {error}
          </span>
        </p>
      ) : null}
    </div>
  );
}
