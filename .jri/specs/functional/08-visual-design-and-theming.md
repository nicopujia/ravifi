---
summary: Defines Ravifi’s quiet photo-led visual hierarchy, responsive mobile behavior, automatic live system theming, and contrast and non-color accessibility requirements.
---

# Visual design and theming

## Design character

Ravifi looks and behaves like a quiet, photo-led journal.

The visual system uses:

- neutral colors;
- generous spacing;
- restrained typography;
- minimal decoration;
- clear but understated controls; and
- photographs as the primary visual element.

It must avoid stereotypical high-energy fitness styling, including aggressive slogans, neon gym palettes, excessive badges, competitive framing, or decorative performance theatrics.

Data remains easy to scan, but it must not visually overpower the photos.

## Information hierarchy

The main hierarchy is:

1. snapshot photo;
2. project day;
3. calendar date;
4. filled measurements; and
5. optional notes and secondary actions.

The new-snapshot action is easy to find without turning the page into a promotional call to action. Destructive actions such as snapshot or account deletion are visually secondary until the user enters their confirmation flow.

## Mobile-friendly behavior

All core flows work in a narrow touch viewport without requiring a desktop layout:

- registration and project setup;
- photo capture or library selection;
- snapshot entry and editing;
- timeline browsing;
- side-by-side comparison;
- chart inspection;
- settings and privacy controls; and
- import, export, and deletion confirmations.

Controls provide adequate touch targets, forms use appropriate mobile input modes, and primary content does not require accidental horizontal page scrolling. The dedicated comparison view preserves its two-photo side-by-side relationship while adapting labels and controls to the available width.

Wider viewports may use more horizontal space but must retain the same content, order, and capabilities.

## Automatic light and dark themes

Ravifi provides both light and dark color schemes and selects between them exclusively from the current operating-system or browser preference.

- There is no manual theme toggle.
- There is no account-level saved theme choice.
- A live change to the system or browser preference updates the app without requiring a reload.
- Dark mode is deliberately designed and is not a simple inversion of light-mode colors.

Both themes preserve the same functionality, information hierarchy, photo prominence, and chart meaning.

## Legibility and accessibility

Both themes must provide accessible contrast meeting WCAG AA contrast expectations for normal text, large text, controls, focus indicators, and meaningful chart elements.

Interactive elements have visible focus and pressed or selected states. Information is not conveyed by color alone. In particular:

- left and right pistol chart lines also use labels, markers, or line styles;
- positive and negative run deltas use text such as faster or slower in addition to color;
- validation and offline states include text; and
- selected comparison snapshots remain identifiable without relying solely on a highlight color.

Photos retain their aspect ratio and are not distorted to fit cards or comparison panels. Charts remain readable in both themes, with labeled units and sufficiently distinct grid, line, point, and text colors.
