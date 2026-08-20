/*
 * Kit tests.
 *
 * `@testing-library/react` is NOT a dependency of this repository and this agent may not add one,
 * so these tests do not mount anything into a DOM. They assert two things instead:
 *
 *  1. the pure logic of the kit — the `m:ss` mask, the description-id wiring, the class joiner;
 *  2. the rendered markup, via `react-dom/server`, which needs no DOM and still proves the
 *     accessibility contract: names, `aria-describedby`, `aria-invalid`, and the fact that every
 *     meaningful state is written in words.
 *
 * Interaction that genuinely needs a browser (focus trap, caret restoration, Escape) is covered by
 * the Playwright suite in e2e/, not here.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import * as kit from './index';
import * as icons from './icons';
import { cx } from './cx';
import { describedBy, errorId, hintId } from './Field';
import { caretForDigits, formatTimeDigits, maskTimeInput, MAX_TIME_DIGITS } from './time-mask';

function render(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

function renderRouted(element: ReactElement): string {
  return renderToStaticMarkup(createElement(MemoryRouter, null, element));
}

/** Replays a sequence of keystrokes through the mask, appending at the caret each time. */
function type(keys: string): string {
  let value = '';
  let caret = 0;
  for (const key of keys) {
    const next = value.slice(0, caret) + key + value.slice(caret);
    const result = maskTimeInput(value, next, caret + 1);
    value = result.value;
    caret = result.caret;
  }
  return value;
}

/** Backspaces once at the end of `value`. */
function backspace(value: string): string {
  const next = value.slice(0, -1);
  return maskTimeInput(value, next, next.length).value;
}

describe('kit surface', () => {
  it('exports every primitive named in the client contract', () => {
    const expected = [
      'Button',
      'IconButton',
      'LinkButton',
      'Field',
      'TextInput',
      'NumberField',
      'TimeField',
      'DateField',
      'TextArea',
      'Checkbox',
      'Dialog',
      'ConfirmDialog',
      'Banner',
      'EmptyState',
      'Card',
      'Photo',
      'MissingPhoto',
      'Spinner',
      'VisuallyHidden',
      'Tabs',
      'Stat',
      'StatList',
    ] as const;
    for (const name of expected) {
      expect(typeof kit[name], name).toBe('function');
    }
  });

  it('exports every icon named in the client contract', () => {
    const expected = [
      'TimelineIcon',
      'CompareIcon',
      'ChartsIcon',
      'SettingsIcon',
      'PlusIcon',
      'CameraIcon',
      'ImageIcon',
      'CloseIcon',
      'ChevronLeftIcon',
      'ChevronRightIcon',
      'CheckIcon',
      'WarningIcon',
      'TrashIcon',
      'EditIcon',
      'DownloadIcon',
      'UploadIcon',
      'CopyIcon',
      'BellIcon',
      'LinkIcon',
      'SignOutIcon',
      'OfflineIcon',
    ] as const;
    for (const name of expected) {
      expect(typeof icons[name], name).toBe('function');
      expect(typeof kit[name], `${name} re-exported`).toBe('function');
    }
  });
});

describe('cx', () => {
  it('joins the truthy class names and collapses an empty result to undefined', () => {
    expect(cx('a', false, undefined, 'b')).toBe('a b');
    expect(cx(undefined, false, null)).toBeUndefined();
    expect(cx('')).toBeUndefined();
  });
});

describe('description ids', () => {
  it('derives stable ids from the control id', () => {
    expect(hintId('weight')).toBe('weight-hint');
    expect(errorId('weight')).toBe('weight-error');
  });

  it('lists only the descriptions that exist, in reading order', () => {
    expect(describedBy('weight', {})).toBeUndefined();
    expect(describedBy('weight', { hint: 'Kilograms' })).toBe('weight-hint');
    expect(describedBy('weight', { error: 'Weight must be greater than zero' })).toBe('weight-error');
    expect(describedBy('weight', { hint: 'Kilograms', error: 'Nope', extra: ['weight-suffix'] })).toBe(
      'weight-hint weight-error weight-suffix',
    );
    // An empty string is not a description.
    expect(describedBy('weight', { hint: '', error: '' })).toBeUndefined();
  });
});

describe('m:ss mask', () => {
  it('renders one and two digits bare and inserts the colon from the third', () => {
    expect(formatTimeDigits('')).toBe('');
    expect(formatTimeDigits('4')).toBe('4');
    expect(formatTimeDigits('43')).toBe('43');
    expect(formatTimeDigits('430')).toBe('4:30');
    expect(formatTimeDigits('1234')).toBe('12:34');
    expect(formatTimeDigits('99959')).toBe('999:59');
  });

  it('lets a user type 430 and see 4:30', () => {
    expect(type('4')).toBe('4');
    expect(type('43')).toBe('43');
    expect(type('430')).toBe('4:30');
    expect(type('1234')).toBe('12:34');
  });

  it('accepts a colon the user types themselves without doubling it', () => {
    expect(type('4:30')).toBe('4:30');
    expect(type('12:34')).toBe('12:34');
  });

  it('ignores characters that are not digits', () => {
    expect(type('4m30s')).toBe('4:30');
    expect(maskTimeInput('4:30', '4:30x', 5).value).toBe('4:30');
  });

  it('does not fight backspace', () => {
    expect(backspace('4:30')).toBe('43');
    expect(backspace('43')).toBe('4');
    expect(backspace('4')).toBe('');
    expect(backspace('')).toBe('');
  });

  it('deletes the minute digit when the colon itself is deleted', () => {
    // Caret sat just after the colon in "4:30"; deleting it must not simply re-insert the colon.
    const result = maskTimeInput('4:30', '430', 1);
    expect(result.value).toBe('30');
    expect(result.caret).toBe(0);
  });

  it('never grows past the largest run the shared codec accepts', () => {
    expect(MAX_TIME_DIGITS).toBe(5);
    expect(type('1234567')).toBe('123:45');
    expect(maskTimeInput('123:45', '123:456', 7).value).toBe('123:45');
  });

  it('never rewrites a value into a different time', () => {
    // 4:99 is wrong, and it is the shared runTime codec's job to say so — not the mask's.
    expect(type('499')).toBe('4:99');
    // A bare 43 stays a bare 43 rather than being "helpfully" turned into 0:43.
    expect(type('43')).toBe('43');
  });

  it('places the caret after the digit the user just typed', () => {
    expect(caretForDigits('4:30', 0)).toBe(0);
    expect(caretForDigits('4:30', 1)).toBe(1);
    expect(caretForDigits('4:30', 2)).toBe(3);
    expect(caretForDigits('4:30', 3)).toBe(4);
    expect(maskTimeInput('43', '430', 3).caret).toBe(4);
  });
});

describe('rendered accessibility contract', () => {
  it('wires a hint, an error and aria-invalid onto a text input', () => {
    const html = render(
      createElement(kit.TextInput, {
        id: 'username',
        label: 'Username',
        hint: 'Lowercase letters and digits.',
        error: 'That username is already taken',
        value: 'ada',
        onChange: () => undefined,
      }),
    );
    expect(html).toContain('for="username"');
    expect(html).toContain('id="username-hint"');
    expect(html).toContain('id="username-error"');
    expect(html).toContain('aria-describedby="username-hint username-error"');
    expect(html).toContain('aria-invalid="true"');
    // The error is text, and it is announced as an error rather than shown only in red.
    expect(html).toContain('That username is already taken');
    expect(html).toContain('Error: ');
    // The entered value survives the error.
    expect(html).toContain('value="ada"');
  });

  it('does not mark a field invalid when there is no error', () => {
    const html = render(
      createElement(kit.TextInput, { id: 'email', label: 'Email', value: '', onChange: () => undefined }),
    );
    expect(html).not.toContain('aria-invalid');
    expect(html).not.toContain('aria-describedby');
  });

  it('describes a number field with its unit and uses the right mobile keypad', () => {
    const decimal = render(
      createElement(kit.NumberField, {
        id: 'weight',
        label: 'Weight',
        mode: 'decimal',
        suffix: 'kg',
        value: '0',
        onChange: () => undefined,
      }),
    );
    // React's server renderer keeps the React prop casing; HTML attribute names are
    // case-insensitive, so the assertion is too.
    expect(decimal).toMatch(/inputmode="decimal"/i);
    expect(decimal).toContain('aria-describedby="weight-suffix"');
    expect(decimal).toContain('id="weight-suffix"');
    // A deliberate zero is a value, not an empty field.
    expect(decimal).toContain('value="0"');

    const integer = render(
      createElement(kit.NumberField, {
        id: 'reps',
        label: 'Pull-ups',
        mode: 'integer',
        value: '',
        onChange: () => undefined,
      }),
    );
    expect(integer).toMatch(/inputmode="numeric"/i);
  });

  it('marks a required field in words', () => {
    const html = render(
      createElement(kit.TextInput, {
        id: 'name',
        label: 'Project name',
        required: true,
        value: '',
        onChange: () => undefined,
      }),
    );
    expect(html).toContain('(required)');
  });

  it('gives an icon button an accessible name and hides the icon itself', () => {
    const html = render(
      createElement(kit.IconButton, { label: 'Delete snapshot' }, createElement(icons.TrashIcon)),
    );
    expect(html).toContain('aria-label="Delete snapshot"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('type="button"');
  });

  it('marks a loading button busy and disabled', () => {
    const html = render(createElement(kit.Button, { loading: true, variant: 'primary' }, 'Save'));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('disabled');
    expect(html).toContain('Save');
  });

  it('defaults a button to type=button so it never submits a form by accident', () => {
    expect(render(createElement(kit.Button, null, 'Cancel'))).toContain('type="button"');
  });

  it('states every banner kind in words', () => {
    const cases: Record<string, string> = {
      info: 'Note',
      warning: 'Warning',
      error: 'Error',
      offline: 'Offline',
      success: 'Success',
    };
    for (const [kind, label] of Object.entries(cases)) {
      const html = render(
        createElement(kit.Banner, { kind: kind as kit.BannerKind, children: 'Something happened.' }),
      );
      expect(html, kind).toContain(label);
      expect(html, kind).toContain('Something happened.');
    }
  });

  it('announces an error banner assertively and everything else politely', () => {
    expect(render(createElement(kit.Banner, { kind: 'error', children: 'Nope' }))).toContain('role="alert"');
    expect(render(createElement(kit.Banner, { kind: 'offline', children: 'No connection' }))).toContain(
      'role="status"',
    );
  });

  it('reserves a photo box from the stored dimensions', () => {
    const portrait = render(
      createElement(kit.Photo, { src: '/api/photos/1', width: 1200, height: 1600, alt: 'Day 12' }),
    );
    expect(portrait).toContain('--photo-ratio:1200 / 1600');
    expect(portrait).toContain('width="1200"');
    expect(portrait).toContain('height="1600"');
    expect(portrait).toContain('alt="Day 12"');

    const landscape = render(
      createElement(kit.Photo, { src: '/api/photos/2', width: 1600, height: 1200, alt: 'Day 13' }),
    );
    expect(landscape).toContain('--photo-ratio:1600 / 1200');
  });

  it('renders the no-photo state as visible text', () => {
    expect(render(createElement(kit.MissingPhoto, {}))).toContain('No photo');
    expect(render(createElement(kit.MissingPhoto, { label: 'Imported without a photo' }))).toContain(
      'Imported without a photo',
    );
  });

  it('renders only the measurements it is given', () => {
    const html = render(
      createElement(kit.StatList, {
        items: [
          { label: 'Weight', value: '82.4 kg' },
          { label: 'Pull-ups', value: '12' },
        ],
      }),
    );
    expect(html).toContain('82.4 kg');
    expect(html).toContain('Pull-ups');
    expect(html).not.toContain('—');
    expect(html).not.toContain('N/A');
  });

  it('marks the selected tab with aria-current as well as a style', () => {
    const html = renderRouted(
      createElement(kit.Tabs, {
        ariaLabel: 'Progress views',
        activeId: 'charts',
        items: [
          { id: 'timeline', label: 'Timeline', to: '/timeline' },
          { id: 'charts', label: 'Charts', to: '/charts' },
        ],
      }),
    );
    expect(html).toContain('aria-label="Progress views"');
    expect(html).toContain('aria-current="page"');
    expect((html.match(/aria-current/g) ?? []).length).toBe(1);
  });

  it('renders a link button as a real anchor', () => {
    const html = renderRouted(
      createElement(kit.LinkButton, { to: '/snapshots/new', children: 'New snapshot' }),
    );
    expect(html).toContain('href="/snapshots/new"');
    expect(html).toContain('New snapshot');
  });

  it('lets Button.module.css own the link button colors', () => {
    // A primary LinkButton carries `.button .primary .link` in that order, and
    // LinkButton.module.css is emitted after Button.module.css. Both are single-class selectors,
    // so a `color` here silently beats `--accent-fg` and paints --text-primary onto the accent
    // fill: 1.69:1 in light, 1.44:1 in dark, against the 4.5:1 that
    // `functional/08-visual-design-and-theming.md` § Legibility and accessibility requires — on
    // the most prominent action in the product. The rendered cascade cannot be measured without a
    // browser, so the rule is pinned at its source instead.
    const linkCss = readFileSync(fileURLToPath(new URL('./LinkButton.module.css', import.meta.url)), 'utf8');
    const declarations = linkCss.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(declarations).not.toMatch(/(^|[;{\s])color\s*:/);

    const buttonCss = readFileSync(fileURLToPath(new URL('./Button.module.css', import.meta.url)), 'utf8');
    expect(buttonCss).toMatch(/\.primary\s*\{[^}]*color:\s*var\(--accent-fg\)/);
    expect(buttonCss).toMatch(/\.danger\s*\{[^}]*color:\s*var\(--danger-fg\)/);
  });

  it('gives a labelled spinner a status role and a hidden label', () => {
    const labelled = render(createElement(kit.Spinner, { label: 'Loading timeline' }));
    expect(labelled).toContain('role="status"');
    expect(labelled).toContain('Loading timeline');
    // An unlabelled spinner is decoration inside a control that already announces itself.
    expect(render(createElement(kit.Spinner, {}))).toContain('aria-hidden="true"');
  });

  it('names a dialog by its own heading and offers a named close control', () => {
    const html = render(
      createElement(kit.Dialog, { open: true, onClose: () => undefined, title: 'Delete snapshot' }, 'Body'),
    );
    expect(html).toContain('<dialog');
    expect(html).toContain('aria-labelledby=');
    expect(html).toContain('Delete snapshot');
    expect(html).toContain('aria-label="Close"');
  });

  it('puts the destructive action inside the confirmation and shows a failure as text', () => {
    const html = render(
      createElement(kit.ConfirmDialog, {
        open: true,
        title: 'Delete snapshot',
        body: 'This cannot be undone.',
        confirmLabel: 'Delete snapshot',
        danger: true,
        error: 'The server could not be reached',
        onConfirm: () => undefined,
        onCancel: () => undefined,
      }),
    );
    expect(html).toContain('This cannot be undone.');
    expect(html).toContain('Cancel');
    expect(html).toContain('The server could not be reached');
    expect(html).toContain('Error');
  });

  it('links a checkbox hint to the input', () => {
    const html = render(
      createElement(kit.Checkbox, {
        id: 'public',
        label: 'Make my profile public',
        hint: 'Anyone with the link can see it.',
        checked: true,
        onChange: () => undefined,
      }),
    );
    expect(html).toContain('aria-describedby="public-hint"');
    expect(html).toContain('id="public-hint"');
    expect(html).toContain('checked');
    expect(html).toContain('for="public"');
  });

  it('renders every icon as an aria-hidden currentColor stroke on a 24 box', () => {
    for (const [name, Icon] of Object.entries(icons)) {
      if (typeof Icon !== 'function' || !name.endsWith('Icon')) continue;
      const html = render(createElement(Icon as () => ReactElement));
      expect(html, name).toContain('viewBox="0 0 24 24"');
      expect(html, name).toContain('stroke="currentColor"');
      expect(html, name).toContain('fill="none"');
      expect(html, name).toContain('aria-hidden="true"');
    }
  });
});
