---
summary: Server composition and dependency container, injectable clock, layering rules, config variables, data-directory layout, background jobs, SPA/static header policy, logging and upload limits.
---

# Server runtime

## Composition

`server/src/index.ts` builds a dependency container and starts the listener:

```ts
const deps = {
  config, db, clock, logger,
  repositories,          // built over db
  services,              // built over repositories + media + mail + push
  media,                 // image processor + photo file store
  mail,                  // Mailer implementation
  push,                  // web-push transport
};
const app = buildApp(deps);
```

`buildApp(deps)` returns a Fastify instance and never reads `process.env` or the wall clock itself. Every increment adds routes and services through this container so integration tests can substitute fakes (`architecture/13-testing-strategy.md`).

**Injectable clock.** `Clock { now(): Date; today(timeZone: string): DateString }` is the only source of current time on the server. Reminder scheduling, token expiry, and session expiry all use it. Direct `new Date()` calls in services are a defect.

## Layering rules

- `routes/*` — schema-parse the request with shared zod schemas, resolve the authenticated account, call one service method, map a thrown `DomainError` to the error envelope. No SQL, no invariants.
- `services/*` — own use cases, invariants, and transaction boundaries. They throw `DomainError(code, { fields, details })` using the codes of `architecture/04-api-contract.md`.
- `repositories/*` — prepared statements, row<->DTO mapping (`snake_case` to `camelCase`). No cross-entity rules.
- `media/`, `portability/`, `mail/`, `push/` — infrastructure adapters behind interfaces declared next to their consumers.

All write use cases go through `withTransaction(fn)` (`BEGIN IMMEDIATE` … `COMMIT`, rollback on throw). Nested calls join the outer transaction. Filesystem effects follow the commit-then-unlink order of `architecture/02-data-model.md`.

## Configuration

One module, validated with zod at startup; a missing or invalid variable aborts the process before the listener opens.

| Variable | Purpose | Default |
| --- | --- | --- |
| `RAVIFI_ENV` | `development` \| `test` \| `production` | `development` |
| `RAVIFI_PORT` / `RAVIFI_HOST` | loopback listener | `8410` / `127.0.0.1` |
| `RAVIFI_PUBLIC_ORIGIN` | absolute origin used in mail links, manifest, profile URLs | — |
| `RAVIFI_DATA_DIR` | root of DB, photos, temp files | — |
| `RAVIFI_CLIENT_DIST` | built client directory | `client/dist` |
| `RAVIFI_SMTP_URL`, `RAVIFI_MAIL_FROM`, `RAVIFI_SUPPORT_EMAIL` | mail transport and headers | — |
| `RAVIFI_VAPID_PUBLIC_KEY`, `RAVIFI_VAPID_PRIVATE_KEY`, `RAVIFI_VAPID_SUBJECT` | Web Push identity | — |
| `RAVIFI_MAX_PHOTO_BYTES` | rejected upload size for one image | `26214400` |
| `RAVIFI_MAX_IMPORT_BYTES` | rejected upload size for one archive | `536870912` |
| `RAVIFI_SESSION_TTL_DAYS` | rolling session lifetime | `30` |
| `RAVIFI_LOG_LEVEL` | pino level | `info` |

The support address and origin are product facts stated in `functional/06-public-experience-and-pwa.md`; they are configuration so tests and development do not depend on production values.

## Storage layout

```
$RAVIFI_DATA_DIR/
  db/ravifi.db            (+ -wal, -shm)
  photos/<xx>/<PHOTO_ULID>.jpg      xx = first two chars of the id
  tmp/uploads/<STAGING_ULID>        staged import payloads
  tmp/photos/<ULID>.jpg             in-flight processed images before rename
```

The data directory is outside any release directory so deployments never touch user data. Paths are always derived from a photo id by a single helper; no path string is stored in the DB for photos.

## Background jobs

Started only when the process is the HTTP server (not under `npm run migrate`), each guarded by a simple in-process mutex:

| Job | Interval | Work |
| --- | --- | --- |
| `reminder-dispatch` | 60 s | `architecture/09-reminders-and-push.md` |
| `expired-cleanup` | 1 h | delete expired sessions, consumed/expired `account_tokens`, expired `import_stagings` and their upload files |
| `photo-gc` | 1 h | unlink photo files with no `photos` row, and delete `photos` rows unreferenced by any snapshot and older than one hour, then unlink their files |

Single-process ownership is what makes these safe without a lock table; see `architecture/00-overview.md`.

## SPA and static serving

The Node process, not nginx, serves the client bundle, so response headers can vary by path:

- `/assets/*` — `Cache-Control: public, max-age=31536000, immutable`.
- `/sw.js`, `/manifest.webmanifest` — `Cache-Control: no-cache`.
- `/robots.txt` — served from a static string that disallows the public-profile path prefix.
- Any other non-`/api` GET — `index.html` with `Cache-Control: no-cache`, the CSP of `architecture/10-security-and-privacy.md`, and `X-Robots-Tag: noindex, nofollow` when the path is under the public-profile prefix (`functional/06` § Public-profile URL and discovery).

## Errors and logging

- `pino` JSON to stdout, collected by journald. Fields: `reqId`, `method`, `path`, `status`, `durationMs`, `accountId` when authenticated.
- Never logged: passwords, password hashes, session or reset tokens, email addresses, note text, photo bytes, push keys. A redaction list in the logger enforces this.
- Unhandled exceptions produce `internal_error` with the `reqId` in the response body's `message` so support mail can reference it.
- `SIGTERM`: stop accepting connections, wait for in-flight requests (10 s cap), stop jobs, checkpoint and close the database.

## Uploads

`@fastify/multipart` with per-route limits (`files: 1`, `fileSize` from config, `fields` small). Photo uploads are processed in memory then written to `tmp/photos`; import uploads stream straight to `tmp/uploads` and are never read fully into memory. Multipart requests are streamed through nginx without request buffering (`architecture/12-operations-and-deployment.md`).
