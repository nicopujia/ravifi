---
summary: Three test layers with the fixed server test-container fixtures, injectable clock, mail/push fakes, image and archive fixtures, required scenario classes, and the round-trip property test.
---

# Testing strategy

Three layers, fixed now because fixtures and seams are what later increments inherit.

## Layer 1 — domain unit tests (`shared`)

Vitest, node environment, no mocks needed because `@ravifi/shared` is pure (`architecture/03-shared-domain-core.md`). Mandatory coverage for anything added there, in particular: project-day and range arithmetic across month/year and leap boundaries, milestone-day generation, decimal weight parse/serialize/delta without floating-point drift, `m:ss` parse/format edge values, delta presence rules with blanks and tested zeroes, chart series construction with single points and empty metrics, and CSV row codecs including quoting, blanks, and invalid forms.

## Layer 2 — API integration tests (`server`)

Vitest with `app.inject()`; no network listener, no browser.

Fixture contract (`server/test/helpers`):

- `createTestApp(overrides?)` builds the container of `architecture/05-server-runtime.md` against a temporary `RAVIFI_DATA_DIR` per test file, runs migrations, and returns `{ app, deps, cleanup }`. Tests never share a database.
- `FixedClock` implements the `Clock` interface; time is advanced explicitly. No test may depend on the real wall clock, which is what makes token expiry and reminder scheduling testable.
- `MemoryMailer` records `{ to, template, tokenLink }`; verification and reset flows read their tokens from it rather than from the database.
- `MemoryPush` records deliveries and can be told to answer `410` or `500` for a given endpoint, so subscription pruning and backoff are covered.
- `seed` helpers: `seedAccount({ verified })`, `seedProject`, `seedSnapshot({ date, metrics, photo })`, `fixtureJpeg(width, height)`, `fixtureZip(entries)` — small real images, because `sharp` is exercised, not stubbed.

Required scenarios per increment include the negative and boundary cases the functional specs describe: unverified access rejection, cross-account access returning 404, duplicate-date conflict responses, project-range rejection with blocking dates, photo-less imported snapshot edit rejection, import preview counts and row numbers, skip versus replace outcomes, import failure leaving the project untouched, export round-trip re-import equality, media authorization after a privacy toggle, and schedule recomputation after project edits and time-zone changes.

Round-trip is asserted as a property: export a seeded project, import the archive into a fresh verified account, and compare the normalized project + snapshot projections and photo bytes (`functional/07-import-export.md` § Round-trip requirement).

## Layer 3 — end-to-end (`e2e`)

Playwright, Chromium plus one WebKit run, against `npm run build` + `npm start` with a seeded temporary data directory and a mail sink written to disk. Deliberately few, deliberately mobile-viewport-first: register→verify→setup, create a snapshot with a photo, dirty-form discard warning, timeline→detail→edit→delete, compare selectors and delta text, chart keyboard point inspection, make profile public and load it while signed out, offline banner with disabled mutations (via route interception), and the deletion flow. Push delivery and OS notification display are not end-to-end tested; the dispatch loop is covered at layer 2.

## Conventions

- Tests live beside their subject as `*.test.ts` in `shared` and `server`; `e2e/*.spec.ts` for Playwright.
- No test reaches the real network, real SMTP, real push service, or the production data directory; the container seams above are the only way to reach infrastructure.
- `npm run test` must pass without any environment variable set beyond what the helpers provide.
- Accessibility assertions (focus visibility, labelled controls, non-colour delta text) are made in layer 3 where the DOM exists.
