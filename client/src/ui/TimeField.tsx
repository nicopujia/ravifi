import { useLayoutEffect, useRef } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import controls from './controls.module.css';
import styles from './TimeField.module.css';
import { cx } from './cx';
import type { BaseFieldProps } from './TextInput';
import { Field, describedBy } from './Field';
import { maskTimeInput } from './time-mask';

export interface TimeFieldProps extends BaseFieldProps {
  /** An `m:ss` string, or a partially typed one. Never a number. */
  value: string;
  onChange(next: string): void;
}

/**
 * A masked `m:ss` entry. Typing `430` shows `4:30`; backspace walks back through the digits and
 * deleting the colon removes the minute digit in front of it. Nothing is rewritten into a
 * different time — `@ravifi/shared`'s `runTime` codec is the only judge of validity.
 */
export function TimeField({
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
}: TimeFieldProps): ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const caretRef = useRef<number | null>(null);

  // The mask can move the caret (a colon appears, a digit disappears), so it is restored after
  // React has committed the new value. Only ever while the field is actually focused.
  useLayoutEffect(() => {
    const element = inputRef.current;
    const caret = caretRef.current;
    caretRef.current = null;
    if (element === null || caret === null) return;
    if (document.activeElement !== element) return;
    element.setSelectionRange(caret, caret);
  });

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    const element = event.target;
    const rawCaret = element.selectionStart ?? element.value.length;
    const masked = maskTimeInput(value, element.value, rawCaret);
    if (masked.value === value) {
      // React will not re-render for an unchanged value, so an ignored keystroke (a letter, a
      // sixth digit) has to be wiped from the DOM here or it would linger on screen.
      element.value = masked.value;
      element.setSelectionRange(masked.caret, masked.caret);
      return;
    }
    caretRef.current = masked.caret;
    onChange(masked.value);
  }

  return (
    <Field htmlFor={id} label={label} hint={hint} error={error} required={required} layout={layout}>
      <input
        ref={inputRef}
        id={id}
        className={cx(controls.control, styles.input, layout === 'row' && controls.figure, layout === 'row' && styles.inRow)}
        type="text"
        value={value}
        onChange={handleChange}
        placeholder="m:ss"
        inputMode="numeric"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-invalid={error !== undefined && error.length > 0 ? true : undefined}
        aria-describedby={describedBy(id, { hint, error })}
      />
    </Field>
  );
}
