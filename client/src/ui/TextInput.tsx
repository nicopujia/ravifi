import type { ReactElement, ReactNode } from 'react';
import controls from './controls.module.css';
import { Field, describedBy, type FieldLayout } from './Field';

/** Everything every entry primitive in the kit accepts. */
export interface BaseFieldProps {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  /** See `FieldProps.layout`. Only the number-shaped fields offer the row. */
  layout?: FieldLayout;
}

export interface TextInputProps extends BaseFieldProps {
  value: string;
  onChange(next: string): void;
  type?: 'text' | 'email' | 'password' | 'url';
  autoComplete?: string;
  placeholder?: string;
  maxLength?: number;
  inputMode?: 'text' | 'email' | 'numeric' | 'decimal' | 'url';
}

/**
 * A controlled single-line input. It never holds a copy of the value and never rewrites it, so a
 * failed validation leaves every other entered value exactly where the user left it
 * (functional/03-snapshots.md § Explicit save and unsaved changes).
 */
export function TextInput({
  id,
  label,
  hint,
  error,
  required = false,
  disabled = false,
  autoFocus = false,
  value,
  onChange,
  type = 'text',
  autoComplete,
  placeholder,
  maxLength,
  inputMode,
}: TextInputProps): ReactElement {
  return (
    <Field htmlFor={id} label={label} hint={hint} error={error} required={required}>
      <input
        id={id}
        className={controls.control}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        placeholder={placeholder}
        maxLength={maxLength}
        inputMode={inputMode}
        aria-invalid={error !== undefined && error.length > 0 ? true : undefined}
        aria-describedby={describedBy(id, { hint, error })}
      />
    </Field>
  );
}
