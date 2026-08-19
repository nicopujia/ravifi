---
summary: Workspace structure, dependency direction, per-workspace internal layout, fixed root script names, and naming conventions.
---

# Repository layout and module boundaries

## Workspaces

npm workspaces, one lockfile at the root. The `.jri` tree is unrelated to the product and is never referenced by build or runtime code.

```
package.json              # workspaces: shared, server, client; root scripts only
tsconfig.base.json
shared/                   # @ravifi/shared - pure, dependency-light domain code
server/                   # @ravifi/server - Fastify app, SQLite, jobs, migrations
client/                   # @ravifi/client - Vite React PWA
docs/                     # product-facing markdown consumed by client docs routes
e2e/                      # Playwright specs and fixtures
deploy/                   # nginx site, systemd units, backup scripts
```

Decisions:

- **Three workspaces, no more.** New code belongs to one of them; a fourth workspace requires revisiting this document.
- **`shared` has no runtime dependencies on Node or DOM APIs.** It may depend only on `zod` and its own code. Anything needing `fs`, `sharp`, `luxon`, `crypto`, or `window` lives in `server` or `client`.
- **Dependency direction is strictly `client -> shared` and `server -> shared`.** `shared` never imports from either; `client` and `server` never import each other. The only contract between them is `architecture/04-api-contract.md`, whose request/response types are declared in `shared`.
- **Product documentation lives in `docs/` as markdown** and is imported by the client at build time (`?raw`) so the public pages required by `functional/07-import-export.md` § Public format documentation and the retention statement required by `functional/02-accounts-projects-and-data.md` § Backups and deletion retention have exactly one source file each.

## `shared` internal layout

```
shared/src/
  calendar/      # date strings, epoch days, project range, project day
  metrics/       # field codecs: weight decimal, reps, run time, formatting
  validation/    # zod schemas for snapshot, project, account inputs
  progress/      # delta computation, chart series construction
  csv/           # version 1 column schema, row codec, row-level validation
  api/           # request/response DTO types, error codes, query key names
  index.ts       # single public entry; deep imports are not part of the contract
```

## `server` internal layout

```
server/src/
  index.ts       # process entry: config, db, app, jobs, graceful shutdown
  app.ts         # buildApp(deps) -> Fastify instance (used by tests)
  config.ts      # env parsing and validation
  db/            # connection, pragmas, migration runner, migrations/*.sql
  repositories/  # prepared-statement data access, one module per table group
  services/      # use cases and invariants; owns transactions
  routes/        # HTTP adapters: parse, authorize, call service, map errors
  media/         # image processing, photo file store
  portability/   # csv+zip import/export orchestration
  mail/          # Mailer interface, SMTP and sink implementations
  push/          # web-push transport, scheduler, dispatcher
  spa/           # index.html serving, asset headers, robots.txt, manifest
  lib/           # clock, ids, logging, errors, crypto helpers
```

Rule: routes contain no SQL and no business rules; services contain no Fastify types; repositories contain no cross-entity invariants. This boundary is what lets later increments add endpoints without re-reading earlier ones.

## `client` internal layout

```
client/src/
  main.tsx, App.tsx
  routes/        # one file per route, thin; composes features
  features/      # auth, project, snapshot, timeline, compare, charts, profile,
                 # portability, reminders, settings
  ui/            # design-system primitives (Button, Field, Dialog, Banner, ...)
  charts/        # SVG chart primitive and axis/series helpers
  lib/           # api client, query keys, connectivity, dirty guard, photo,
                 # markdown, install prompt, push registration
  styles/        # tokens.css, base.css, and CSS Modules co-located elsewhere
  content/       # thin wrappers that render docs/*.md
  sw.ts          # service worker source (injectManifest build)
```

## Scripts contract

Root `package.json` exposes the commands every increment and the deploy procedure rely on; their names are fixed:

- `npm run dev` – server with watch plus Vite dev server (client proxies `/api` and `/robots.txt` to the server port).
- `npm run build` – `shared` types, `client` static bundle into `client/dist`, `server` into `server/dist`.
- `npm start` – run the built server; it serves `client/dist`.
- `npm run test` – Vitest across `shared` and `server`.
- `npm run test:e2e` – Playwright against a built app with a seeded temp data directory.
- `npm run lint`, `npm run typecheck` – ESLint (flat config) and `tsc --noEmit` across workspaces.
- `npm run migrate` – apply pending migrations against `RAVIFI_DATA_DIR` without starting the HTTP listener.

## Naming conventions

- TypeScript identifiers and JSON payload fields: `camelCase`.
- SQLite tables and columns: `snake_case`; repositories map between the two so no snake_case leaks into services, client, or API payloads.
- CSV headers: exactly the names fixed by `functional/07-import-export.md` § Version 1 CSV schema, defined once in `shared/src/csv`.
- Files: `kebab-case.ts`, React components `PascalCase.tsx` with `Component.module.css` beside them.
