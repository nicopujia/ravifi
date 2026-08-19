import type { ReactElement } from 'react';
import controls from './controls.module.css';
import styles from './TextArea.module.css';
import { cx } from './cx';
import type { BaseFieldProps } from './TextInput';
import { Field, describedBy } from './Field';

export interface TextAreaProps extends BaseFieldProps {
  value: string;
  onChange(next: string): void;
  rows?: number;
  maxLength?: number;
}

/** Multi-line entry. The stored source is what round-trips here, so nothing is ever normalised
 *  on the way in or out (architecture/06-client-architecture.md § Markdown rendering). */
export function TextArea({
  id,
  label,
  hint,
  error,
  required = false,
  disabled = false,
  autoFocus = false,
  value,
  onChange,
  rows = 6,
  maxLength,
}: TextAreaProps): ReactElement {
  return (
    <Field htmlFor={id} label={label} hint={hint} error={error} required={required}>
      <textarea
        id={id}
        className={cx(controls.control, styles.area)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        maxLength={maxLength}
        aria-invalid={error !== undefined && error.length > 0 ? true : undefined}
        aria-describedby={describedBy(id, { hint, error })}
      />
    </Field>
  );
}
