import type { ReactElement } from 'react';
import controls from './controls.module.css';
import styles from './NumberField.module.css';
import type { BaseFieldProps } from './TextInput';
import { cx } from './cx';
import { Field, describedBy } from './Field';

export interface NumberFieldProps extends BaseFieldProps {
  value: string;
  onChange(next: string): void;
  mode: 'decimal' | 'integer';
  /** Unit shown beside the box, e.g. `kg` or `reps`. Also announced as a description. */
  suffix?: string;
  placeholder?: string;
}

/**
 * A number-shaped text input. The value is ALWAYS the raw string the browser produced: parsing,
 * rounding and precision rules belong to the codecs in `@ravifi/shared`, which is what keeps a
 * half-typed `1.` or a deliberate `0` from being destroyed while the user is still typing.
 *
 * `type="text"` with an `inputMode` is deliberate: `type="number"` silently discards values the
 * browser dislikes, scrolls under the cursor, and hides the exact characters the shared parser
 * needs to report a precise error about.
 */
export function NumberField({
  id,
  label,
  hint,
  error,
  required = false,
  disabled = false,
  autoFocus = false,
  layout = 'stack',
  value,
  onChange,
  mode,
  suffix,
  placeholder,
}: NumberFieldProps): ReactElement {
  const suffixId = suffix === undefined ? undefined : `${id}-suffix`;
  return (
    <Field htmlFor={id} label={label} hint={hint} error={error} required={required} layout={layout}>
      <div className={styles.row}>
        <input
          id={id}
          className={cx(controls.control, layout === 'row' && controls.figure)}
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required={required}
          disabled={disabled}
          autoFocus={autoFocus}
          placeholder={placeholder}
          inputMode={mode === 'decimal' ? 'decimal' : 'numeric'}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error !== undefined && error.length > 0 ? true : undefined}
          aria-describedby={describedBy(id, {
            hint,
            error,
            extra: suffixId === undefined ? [] : [suffixId],
          })}
        />
        {suffix === undefined ? null : (
          <span className={styles.suffix} id={suffixId}>
            {suffix}
          </span>
        )}
      </div>
    </Field>
  );
}
