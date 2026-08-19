import type { ReactElement } from 'react';
import controls from './controls.module.css';
import type { BaseFieldProps } from './TextInput';
import { Field, describedBy } from './Field';

export interface DateFieldProps extends BaseFieldProps {
  /** An ISO `YYYY-MM-DD` string, exactly the shape `@ravifi/shared` calendar helpers accept. */
  value: string;
  onChange(next: string): void;
  min?: string;
  max?: string;
}

/** The native date control: it is the one input every mobile platform already does well, and its
 *  value shape is already the calendar-date string the shared core speaks. */
export function DateField({
  id,
  label,
  hint,
  error,
  required = false,
  disabled = false,
  autoFocus = false,
  value,
  onChange,
  min,
  max,
}: DateFieldProps): ReactElement {
  return (
    <Field htmlFor={id} label={label} hint={hint} error={error} required={required}>
      <input
        id={id}
        className={controls.control}
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        min={min}
        max={max}
        aria-invalid={error !== undefined && error.length > 0 ? true : undefined}
        aria-describedby={describedBy(id, { hint, error })}
      />
    </Field>
  );
}
