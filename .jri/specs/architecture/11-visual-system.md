---
summary: CSS custom-property token layer with media-query-only theming, layout breakpoints and photo aspect handling, UI primitive inventory, and the bespoke SVG chart primitive contract with non-colour and keyboard accessibility built in.
---

# Visual system

The design character, hierarchy, mobile behavior, theming, and accessibility rules are stated in `functional/08-visual-design-and-theming.md`. This document fixes the mechanism, because a token layer and a chart contract are expensive to retrofit across finished views.

## Token layer

`client/src/styles/tokens.css` declares every colour, space, radius, type, and elevation value as CSS custom properties on `:root`, with a deliberate dark set inside `@media (prefers-color-scheme: dark)`:

```css
:root {
  --surface-page, --surface-raised, --surface-sunken;
  --text-primary, --text-secondary, --text-inverse;
  --border-subtle, --border-strong, --focus-ring;
  --control-bg, --control-bg-hover, --control-bg-active, --control-fg;
  --accent, --accent-fg;               /* single restrained accent */
  --danger, --danger-fg;
  --chart-grid, --chart-axis, --chart-line-1, --chart-line-2, --chart-point;
  --space-1 … --space-8, --radius-sm/md/lg, --font-size-xs … --font-size-2xl,
  --line-height-tight/normal, --font-weight-normal/medium/semibold;
}
```

Rules:

- Component CSS may reference only tokens; literal colours in component styles are defects. Changing the palette must be a one-file change.
- Both palettes are authored independently and each is checked against WCAG AA at authoring time; the dark set is not a computed inversion.
- Two `<meta name="theme-color" media="(prefers-color-scheme: ...)">` tags mirror `--surface-page`.
- **No JavaScript theme state, no `data-theme` attribute, no stored preference.** Media-query-driven custom properties are what make a live system-preference change repaint without a reload and make a manual toggle impossible to add by accident.

`base.css` holds the reset, typography defaults, `:focus-visible` ring built from `--focus-ring`, and `@media (prefers-reduced-motion: reduce)` transition suppression.

## Layout mechanism

- Mobile-first CSS; two breakpoints only, exported as tokens: `--bp-md: 48rem`, `--bp-lg: 72rem`. Wider viewports add horizontal space and reposition navigation without adding or removing content.
- The app frame is a single `AppShell` component: header, main region, and a bottom navigation bar on narrow viewports that becomes a side rail at `--bp-md`, carrying the same destinations in the same order.
- Photos are always rendered inside an aspect-ratio box computed from the stored `width`/`height` with `object-fit: contain`, so nothing crops or stretches and no layout shift occurs while loading.
- The comparison view uses a two-column grid that never collapses to one column; labels, selectors, and delta rows reflow within their column instead.
- `overflow-x` is not used on page containers; long content wraps or scrolls inside its own component.

## UI primitives

`client/src/ui/` owns the shared primitives, each with token-only styling, a visible focus state, and a pressed/selected state: `Button` (`variant: primary | quiet | danger`), `IconButton`, `Field` (label, hint, error, `inputMode`), `NumberField`, `TimeField` (`m:ss` masked input), `DateField`, `TextArea`, `Dialog` (focus trap, `Esc`, used by every confirmation flow), `Banner` (`kind: info | warning | error | offline`), `EmptyState`, `Card`, `Tabs`, `VisuallyHidden`, `Spinner`.

Destructive actions use `variant="danger"` only inside their confirmation dialog; the trigger elsewhere is `quiet`.

Every state that carries meaning renders text: offline banners, validation errors, delta direction words, and selected-comparison indicators are labelled, never colour-only.

## Chart primitive

`client/src/charts/LineChart.tsx` is bespoke SVG. Contract:

```ts
type LineChartProps = {
  series: { id: string; label: string; points: { x: number; y: number;
            date: string; valueLabel: string }[];
            marker: 'circle' | 'square'; dash: 'solid' | 'dashed' }[];
  xDomain: [number, number];        // Day 1 .. duration
  xLabel: string;                   // "Project day"
  yLabel: string;                   // unit label
  yFormat: (v: number) => string;   // kg, reps, or m:ss
  invertY?: boolean;                // run chart
  emptyMessage: string;
};
```

Decisions:

- Series data comes from `buildChartSeries` in `@ravifi/shared`; the component contains no metric knowledge, no unit logic, and no reversal decision of its own beyond `invertY`.
- Distinguishability without colour is built into the contract: every series carries a `marker` shape and a `dash` style plus an inline end-of-line label, so the two pistol lines differ by three non-colour channels.
- Point inspection works through pointer, touch, and keyboard: each point is a focusable element in DOM order with an `aria-label` combining project day, calendar date, and formatted value; arrow keys move between points; a tooltip mirrors the same text visually.
- Every chart also renders a `VisuallyHidden` `<table>` of its points, giving screen readers and copy-paste the exact values without a separate feature.
- Rendering is resolution-independent SVG sized by its container; no canvas, no fixed pixel dimensions, no chart library. This is why reversed axes, focusable points, and token-driven theming need no workarounds.

## Iconography and assets

Inline SVG components in `client/src/ui/icons/`, `currentColor` only; no icon font, no sprite fetch. System font stack (`system-ui` first) so no webfont download is required for first paint; if a display face is added later it must be self-hosted to satisfy the CSP `font-src 'self'`.
