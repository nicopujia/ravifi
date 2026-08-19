/**
 * The small form engine the five auth routes share
 * (`architecture/06-client-architecture.md` § Forms and the dirty guard).
 *
 * There is no form library and, more importantly, no second validator: the schema handed in is the
 * shared zod schema the server parses the same request with, so a value this form accepts cannot be
 * rejected by the server for a different reason. Validation runs on blur and on submit.
 *
 * Server issues land in the same error map as local ones. `error.fields` carries stable codes, so a
 * rejected field gets its sentence from `lib/messages.ts` exactly as a locally caught one does, and
 * no message is written twice. Codes that are about the form as a whole — wrong password, a taken
 * username — become either the form-level message or, where the config says which input owns them,
 * that input's message.
 *
 * A failed submit changes nothing but the messages: every entered value stays where the user left
 * it, which is what lets them fix one field and try again (`functional/06` § Connectivity).
 */

import { useState } from 'react';
import type { FormEvent } from 'react';
import type { ZodTypeAny } from 'zod';
import { issuesFromZodError, type ApiErrorCode } from '@ravifi/shared';
import { ApiError } from '../../lib/api';
import { messageForApiError, messageForFieldCode } from '../../lib/messages';

/** String values only: parsing text into domain values is `@ravifi/shared`'s job, never a form's. */
export type FormValues = Record<string, string>;

export type FormErrors<V extends FormValues> = Partial<Record<keyof V & string, string>>;

export interface AuthFormConfig<V extends FormValues> {
  /** The initial value of every input, so the form is controlled from the first render. */
  initial: V;
  /** The shared zod schema this payload is parsed with on both sides of the wire. */
  schema: ZodTypeAny;
  /** Performs the request. Resolving means the server answered 2xx; anything else throws. */
  submit(values: V): Promise<void>;
  /**
   * API error codes that belong beside one input rather than above the form — `username_taken` on
   * the username input, for instance. Anything not listed becomes the form-level message.
   */
  fieldForApiCode?: Partial<Record<ApiErrorCode, keyof V & string>>;
}

export interface AuthForm<V extends FormValues> {
  values: V;
  errors: FormErrors<V>;
  /** The one message that is about the request rather than about a single input. */
  formError: string | null;
  submitting: boolean;
  setValue(key: keyof V & string, next: string): void;
  /** Validates one input after the user leaves it. */
  blur(key: keyof V & string): void;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
}

/** The whole payload, parsed by the shared schema: field name -> stable issue code. */
function issueCodes<V extends FormValues>(schema: ZodTypeAny, values: V): Record<string, string> {
  const result = schema.safeParse(values);
  return result.success ? {} : issuesFromZodError(result.error);
}

export function useAuthForm<V extends FormValues>(config: AuthFormConfig<V>): AuthForm<V> {
  const [values, setValues] = useState<V>(config.initial);
  const [errors, setErrors] = useState<FormErrors<V>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function setValue(key: keyof V & string, next: string): void {
    setValues((current) => ({ ...current, [key]: next }));
    // A message about the old text must not sit under the new text.
    setErrors((current) => {
      if (current[key] === undefined) return current;
      const { [key]: _cleared, ...rest } = current;
      return rest as FormErrors<V>;
    });
  }

  function blur(key: keyof V & string): void {
    const code = issueCodes(config.schema, values)[key];
    setErrors((current) => {
      if (code === undefined) {
        if (current[key] === undefined) return current;
        const { [key]: _cleared, ...rest } = current;
        return rest as FormErrors<V>;
      }
      return { ...current, [key]: messageForFieldCode(code) };
    });
  }

  /** Turns whatever the request threw into messages, without ever inventing a saved state. */
  function applyRequestFailure(error: unknown): void {
    if (error instanceof ApiError && error.fields !== undefined) {
      const next: FormErrors<V> = {};
      const unattached: string[] = [];
      for (const [field, code] of Object.entries(error.fields)) {
        if (Object.prototype.hasOwnProperty.call(values, field)) {
          next[field as keyof V & string] = messageForFieldCode(code);
        } else {
          // An issue about a value this form does not show still has to be readable somewhere.
          unattached.push(messageForFieldCode(code));
        }
      }
      setErrors(next);
      setFormError(unattached.length > 0 ? unattached.join(' ') : null);
      if (Object.keys(next).length > 0 || unattached.length > 0) return;
    }

    if (error instanceof ApiError) {
      const field = config.fieldForApiCode?.[error.code];
      if (field !== undefined) {
        setErrors({ [field]: messageForApiError(error) } as FormErrors<V>);
        setFormError(null);
        return;
      }
    }

    setFormError(messageForApiError(error));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);
    const codes = issueCodes(config.schema, values);
    const entries = Object.entries(codes);
    if (entries.length > 0) {
      const next: FormErrors<V> = {};
      const unattached: string[] = [];
      for (const [field, code] of entries) {
        if (Object.prototype.hasOwnProperty.call(values, field)) {
          next[field as keyof V & string] = messageForFieldCode(code);
        } else {
          unattached.push(messageForFieldCode(code));
        }
      }
      setErrors(next);
      if (unattached.length > 0) setFormError(unattached.join(' '));
      return;
    }

    setErrors({});
    setSubmitting(true);
    void config
      .submit(values)
      .catch((error: unknown) => {
        applyRequestFailure(error);
      })
      .finally(() => {
        setSubmitting(false);
      });
  }

  return { values, errors, formError, submitting, setValue, blur, onSubmit };
}
