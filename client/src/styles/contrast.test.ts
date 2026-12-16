/**
 * WCAG AA verification of the token palettes.
 *
 * `.jri/specs/functional/08-visual-design-and-theming.md` § Legibility and accessibility requires
 * both themes to meet AA for normal text, large text, controls, focus indicators and meaningful
 * chart elements, and `architecture/11` requires each palette to be checked at authoring time
 * rather than derived from the other. This test parses tokens.css itself, so a palette edit that
 * breaks contrast fails the build instead of shipping.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8');

/** Pulls the `--name: #hex;` declarations out of one `:root { ... }` block. */
function palette(source: string, { dark }: { dark: boolean }): Record<string, string> {
  const darkIndex = source.indexOf('@media (prefers-color-scheme: dark)');
  const block = dark ? source.slice(darkIndex) : source.slice(0, darkIndex);
  const tokens: Record<string, string> = {};
  for (const match of block.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g)) {
    const [, name, value] = match;
    if (name && value) tokens[name] = value;
  }
  return tokens;
}

function channel(hex: string, start: number): number {
  const raw = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
  return raw <= 0.04045 ? raw / 12.92 : ((raw + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
  return 0.2126 * channel(full, 1) + 0.7152 * channel(full, 3) + 0.0722 * channel(full, 5);
}

function ratio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** [foreground token, background token, minimum ratio, what it is]. */
const REQUIREMENTS: [string, string, number, string][] = [
  ['--text-primary', '--surface-page', 4.5, 'body text on the page'],
  ['--text-primary', '--surface-raised', 4.5, 'body text on a card'],
  ['--text-primary', '--surface-sunken', 4.5, 'body text on a sunken panel'],
  ['--text-secondary', '--surface-page', 4.5, 'secondary text on the page'],
  ['--text-secondary', '--surface-raised', 4.5, 'secondary text on a card'],
  ['--text-secondary', '--surface-sunken', 4.5, 'secondary text on a sunken panel'],
  ['--control-fg', '--control-bg', 4.5, 'control label'],
  ['--control-fg', '--control-bg-hover', 4.5, 'control label, hovered'],
  ['--control-fg', '--control-bg-active', 4.5, 'control label, pressed'],
  ['--action-fg', '--action', 4.5, 'primary button label'],
  ['--accent-fg', '--accent', 4.5, 'text on the accent'],
  ['--danger-fg', '--danger', 4.5, 'destructive button label'],
  ['--text-primary', '--accent-quiet', 4.5, 'text on the quiet accent wash'],
  ['--text-primary', '--danger-quiet', 4.5, 'text on the quiet danger wash'],
  // Non-text contrast: UI boundaries, focus indicators and meaningful chart marks need 3:1.
  ['--border-strong', '--surface-page', 3, 'a strong border against the page'],
  ['--focus-ring', '--surface-page', 3, 'focus ring on the page'],
  ['--focus-ring', '--surface-raised', 3, 'focus ring on a card'],
  ['--chart-axis', '--surface-page', 3, 'chart axis'],
  ['--chart-line-1', '--surface-page', 3, 'first chart series'],
  ['--chart-line-2', '--surface-page', 3, 'second chart series'],
  ['--chart-point', '--surface-page', 3, 'chart point'],
  ['--accent', '--surface-page', 3, 'accent used as a boundary or mark'],
  ['--danger', '--surface-page', 3, 'danger used as a boundary or mark'],
];

for (const scheme of ['light', 'dark'] as const) {
  describe(`${scheme} palette`, () => {
    const tokens = palette(css, { dark: scheme === 'dark' });

    it('declares every token the requirements reference', () => {
      const missing = [...new Set(REQUIREMENTS.flatMap(([fg, bg]) => [fg, bg]))].filter(
        (name) => tokens[name] === undefined,
      );
      expect(missing).toEqual([]);
    });

    it.each(REQUIREMENTS)('%s on %s meets %s:1 (%s)', (fg, bg, minimum, what) => {
      const foreground = tokens[fg];
      const background = tokens[bg];
      expect(foreground, `${fg} is undefined in the ${scheme} palette`).toBeDefined();
      expect(background, `${bg} is undefined in the ${scheme} palette`).toBeDefined();
      const measured = ratio(foreground as string, background as string);
      expect(
        measured,
        `${what}: ${fg} (${foreground}) on ${bg} (${background}) is ${measured.toFixed(2)}:1, below ${minimum}:1`,
      ).toBeGreaterThanOrEqual(minimum);
    });
  });
}

describe('the two chart series stay distinguishable from each other', () => {
  // Colour alone never carries meaning (the chart primitive also varies marker and dash), but the
  // two pistol lines should still not be near-identical for someone who can see colour.
  it.each(['light', 'dark'] as const)('%s', (scheme) => {
    const tokens = palette(css, { dark: scheme === 'dark' });
    expect(ratio(tokens['--chart-line-1'] as string, tokens['--chart-line-2'] as string)).toBeGreaterThan(1.3);
  });
});
