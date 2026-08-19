---
summary: Twelve-increment build order with governing documents, hard ordering constraints, and a per-increment definition of done.
---

# Increment plan

Build order, chosen so each increment lands a usable slice and no increment needs a decision a later one owns. Each row lists the architecture documents that govern it; the functional specs remain the only authority on behavior.

| # | Increment | Delivers | Governed by |
| --- | --- | --- | --- |
| 1 | Foundation and public shell | Workspaces, scripts, config, SQLite + migration runner, Fastify skeleton with `/api/health`, SPA shell with token layer and app frame, landing page, docs route mechanism, PWA manifest and caching service worker, offline banner, deploy scripts and unit | 01, 02, 05, 06, 11, 12 |
| 2 | Accounts and authentication | Register, verification mail and confirm/resend, sign-in, sign-out, session cookie, password recovery, `Mailer`, rate limits, guards | 02, 04, 05, 10 |
| 3 | Project calendar | Shared calendar module, project setup, project edit with range-conflict rejection, project settings view | 02, 03, 04 |
| 4 | Snapshot write path | Shared metric codecs and validators, photo pipeline both sides, media endpoint, create/edit/delete, dirty guard, notes rendering | 02, 03, 04, 06, 07, 10 |
| 5 | Timeline and detail | Snapshot list query and cache invalidation rule, timeline cards, empty state, detail view | 03, 04, 06, 11 |
| 6 | Compare | Delta computation in shared, side-by-side view, selectors, signed and worded deltas | 03, 04, 06, 11 |
| 7 | Charts | Chart series in shared, SVG chart primitive, five charts, keyboard inspection, hidden data tables | 03, 04, 06, 11 |
| 8 | Public profile | Visibility setting, public projection serializer, `/u/...` routes, three-layer noindex, media authorization for public photos | 04, 06, 10 |
| 9 | Export and format docs | CSV schema module, streaming ZIP export, `/docs/csv-format` generated from the schema | 03, 04, 08 |
| 10 | Import | Upload staging, validation stages, preview, conflict policy, atomic apply, setup-time import | 03, 04, 08 |
| 11 | Reminders | VAPID config, subscription endpoints, schedule materialization and dispatch job, service-worker push handlers, enablement states, install guidance page | 04, 05, 09 |
| 12 | Account lifecycle and hardening | Username change, deletion flow and cascade, backup and retention scripts plus `/docs/data-retention`, monitoring, accessibility and contrast pass | 02, 10, 11, 12, 13 |

## Ordering constraints

- Increment 4 must land the photo pipeline and media endpoint before 5–8, which all render photos; retrofitting the canonical representation after views exist means re-encoding stored data.
- Increment 9 must precede 10: the CSV schema module is the importer's input contract, and export archives are the importer's best test fixture.
- Increment 3 must precede 11: reminder materialization reads project metadata and calls `recomputeSchedule` from the project service, so that seam exists before push arrives.
- Increment 1 must land the migration runner, dependency container, and injectable clock; every later increment adds schema and services through those seams rather than inventing its own.
- The reminder recomputation call site is added to the project service in increment 3 as a no-op hook and implemented in 11, so no later increment has to revisit project editing.

## Definition of done for every increment

1. Behavior matches the cited functional sections, including their negative and boundary cases.
2. New rules live in `@ravifi/shared` if both client and server need them.
3. Schema changes ship as a new numbered forward-only migration.
4. Layer 1 and layer 2 tests cover the added surface using the fixtures of `architecture/13-testing-strategy.md`; layer 3 gains a scenario when a new user-visible flow appears.
5. `npm run lint`, `npm run typecheck`, and `npm run test` pass.
6. New views use only design tokens and UI primitives, work in a narrow touch viewport, and read correctly in both colour schemes.
7. No server-dependent action reports success without a 2xx response, and no state is queued while offline.
