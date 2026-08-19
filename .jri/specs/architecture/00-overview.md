---
summary: System context, fixed technology stack with rationale, cross-cutting invariants, and index of all architecture documents.
---

# Ravifi architecture overview

Behavior is defined only by the functional specifications (`functional/01-product-scope.md` … `functional/08-visual-design-and-theming.md`). These architecture documents add the technical decisions that later increments must share, or that are expensive to undo once code exists. Where a decision is not recorded here, the increment that first needs it decides it and the following increments read it from the code.

## System context

One origin, one node, one process family:

```
browser / installed PWA
   |  HTTPS (single origin, per functional/01 "Service shape")
   v
nginx  (TLS via Let's Encrypt, reverse proxy only)
   |  HTTP on 127.0.0.1
   v
ravifi server  (Node.js, Fastify, single process)
   |-- SQLite database file      (structured data)
   |-- photo files on local disk (processed snapshot images)
   |-- loopback SMTP  -> transactional mail
   |-- Web Push (VAPID) -> browser push services
```

Decisions:

- **Single origin.** App shell, JSON API, photo media, public profiles, and documentation pages are all served from the production origin named in `functional/01-product-scope.md` § Service shape. No separate API or media host, no CORS surface, host-only cookies.
- **Single writer.** Exactly one server process owns the SQLite file and runs the reminder scheduler. Nothing in the design may assume it can be scaled to several concurrent instances without revisiting `architecture/02-data-model.md` and `architecture/09-reminders-and-push.md`.
- **Server is the source of truth.** The client holds cache, never a queue. This follows `functional/02-accounts-projects-and-data.md` § Server-backed data behavior and `functional/06-public-experience-and-pwa.md` § Connectivity and offline state, and it forbids introducing background sync, IndexedDB write queues, or optimistic mutation results anywhere in the client.

## Technology decisions

| Concern | Decision | Why it is recorded here |
| --- | --- | --- |
| Language | TypeScript 5.x, `strict`, ESM only, in every workspace | Shared domain code must compile for both client and server |
| Runtime | Node.js 22 LTS | Native `fetch`, stable ESM, systemd-friendly |
| HTTP server | Fastify 5 | Plugin model for cookies, multipart, rate limiting; `app.inject` for tests |
| Database | SQLite via `better-sqlite3`, WAL mode | Matches single-node scale; synchronous API simplifies transactional invariants |
| Schema evolution | Numbered SQL migrations applied at server startup | Every increment adds schema the same way |
| Client | React 19 + Vite 6 SPA, React Router 7, TanStack Query 5 | One data-cache and invalidation model for all progress views |
| Styling | Hand-written CSS with custom-property design tokens + CSS Modules | System-only theming (`functional/08` § Automatic light and dark themes) needs no runtime theme state |
| Charts | Bespoke SVG chart primitive in-repo, no charting library | Reversed time axis, keyboard point inspection, colour-independent series distinction (`functional/04` § Automatic charts, `functional/08` § Legibility and accessibility) |
| Markdown | `markdown-it` (`html: false`) + link-protocol allowlist + DOMPurify pass, client-side only | Single safe renderer for owner and public views |
| Images | Client: `createImageBitmap` + canvas. Server: `sharp` | Canonical representation must be identical on both paths (`architecture/07-photos-and-media.md`) |
| CSV | `csv-parse` / `csv-stringify` driven by one shared column schema | Export, import, and the public format page must never drift |
| ZIP | `yazl` (write), `yauzl` (read), streaming | Archives can hold hundreds of photos |
| Push | `web-push` with VAPID | Only defined delivery channel (`functional/05-reminders.md`) |
| Mail | `nodemailer` over loopback SMTP behind a `Mailer` interface | Test and dev sinks; MTA choice stays operational |
| Time zones | `luxon`, server side only, exclusively for reminder instant math | Calendar dates elsewhere are plain strings |
| IDs | ULID strings (`ulidx`) for all entity primary keys | Sortable, non-sequential, safe in URLs and file names |
| Tests | Vitest (unit + API integration), Playwright (a few end-to-end flows) | Shared fixture and clock conventions |

Replacing any row above after several increments exist is a rewrite, not a refactor; that is why they are fixed now.

## Cross-cutting invariants

1. **Calendar dates are strings.** Every project date, snapshot date, and CSV date is a `YYYY-MM-DD` string; project-day arithmetic is integer arithmetic on epoch-day numbers derived from those strings (`architecture/03-shared-domain-core.md`). No `Date` object, timestamp, or UTC offset participates in project-day math, per `functional/01-product-scope.md` § Project calendar.
2. **Missing is NULL.** Untested metrics are SQL `NULL`, JSON `null`, and empty CSV fields; a tested zero is the integer `0`. No sentinel values, no `-1`, no empty strings for numbers.
3. **One shared validator.** Field-level rules from `functional/03-snapshots.md` § Numeric input and validation exist once, in the shared workspace, and are used by client forms, API handlers, and the CSV importer.
4. **Capability-gated views.** Timeline, detail, compare, and chart components are written once and receive a viewer capability object; the public profile renders the same components with owner actions absent (`functional/06` § Public-profile content). No parallel "public" component tree.
5. **Explicit failure.** No UI success state is derived from anything but a 2xx server response; the API client distinguishes network failure from server rejection so offline states are never rendered as saved data.

## Document index

| Document | Covers |
| --- | --- |
| `architecture/01-repository-layout.md` | Workspaces, module boundaries, build and run scripts |
| `architecture/02-data-model.md` | SQLite schema, canonical value encodings, migrations, deletion cascade |
| `architecture/03-shared-domain-core.md` | Pure domain module: calendar math, validation, deltas, chart series, formatting |
| `architecture/04-api-contract.md` | HTTP surface, payload shapes, error envelope, response headers |
| `architecture/05-server-runtime.md` | Server layering, config, transactions, storage layout, background jobs, logging |
| `architecture/06-client-architecture.md` | Routing, data cache, forms and dirty guard, offline surface, PWA shell |
| `architecture/07-photos-and-media.md` | Canonical processed image, both processing paths, storage, media authorization |
| `architecture/08-import-export-pipeline.md` | CSV schema module, validation stages, staging, atomic apply, streaming export |
| `architecture/09-reminders-and-push.md` | Subscription model, schedule materialization, dispatch loop, service-worker handlers |
| `architecture/10-security-and-privacy.md` | Credentials, sessions, CSRF, CSP, authorization, noindex, rate limits, deletion |
| `architecture/11-visual-system.md` | Token layer, theming mechanism, chart primitive contract, accessibility patterns |
| `architecture/12-operations-and-deployment.md` | Environment, nginx, systemd, release procedure, backups and retention |
| `architecture/13-testing-strategy.md` | Test layers, fixtures, injectable clock, mail and push fakes |
| `architecture/14-increment-plan.md` | Build order, increment boundaries, governing documents |
