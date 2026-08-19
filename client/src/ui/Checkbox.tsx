import type { ReactElement, ReactNode } from 'react';
import styles from './Checkbox.module.css';
import { cx } from './cx';
import { hintId } from './Field';

export interface CheckboxProps {
  id: string;
  label: ReactNode;
  checked: boolean;
  onChange(next: boolean): void;
  hint?: ReactNode;
  disabled?: boolean;
}

/** The whole row is the label, so the touch target is the text as well as the box. */
export function Checkbox({ id, label, checked, onChange, hint, disabled = false }: CheckboxProps): ReactElement {
  const hasHint = hint !== undefined && hint !== null && hint !== '';
  return (
    <div className={cx(styles.row, disabled && styles.disabled)}>
      <input
        id={id}
        className={styles.input}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={hasHint ? hintId(id) : undefined}
      />
      <span className={styles.text}>
        <label className={styles.label} htmlFor={id}>
          {label}
        </label>
        {hasHint ? (
          <span className={styles.hint} id={hintId(id)}>
            {hint}
          </span>
        ) : null}
      </span>
    </div>
  );
}
