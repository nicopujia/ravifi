---
summary: Complete HTTP surface, payload projections, error envelope with stable codes and status mapping, media URL policy, and the whole-list snapshot fetch decision.
---

# HTTP API contract

All JSON endpoints live under `/api` on the single origin. Payload fields are `camelCase`. This document fixes the surface, the shapes, and the failure vocabulary; behavior is in the functional specs cited per group.

## Conventions

- Request and response bodies are `application/json`, except photo upload and import upload (`multipart/form-data`) and export (`application/zip`).
- Authentication is the session cookie (`architecture/10-security-and-privacy.md`). All mutating requests must carry `X-Ravifi-Client: 1`.
- Every `/api` response carries `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`.
- Dates are `YYYY-MM-DD`; instants are ISO-8601 UTC; untested metrics are `null`; weight is a canonical decimal **string**; run time is `runSeconds` (integer) in payloads and is formatted for display by the client.
- Snapshots are addressed by `snapshotId` in the API. The client's date-based routes resolve ids from the snapshot list; the API never keys a mutation by date.

## Error envelope

```json
{ "error": { "code": "validation_failed",
              "message": "human sentence",
              "fields": { "weightKg": "weight_not_positive" },
              "details": { } } }
```

`code` values (stable, exported from `shared/src/api`): `validation_failed`, `unauthenticated`, `email_unverified`, `forbidden`, `not_found`, `username_taken`, `email_taken`, `invalid_credentials`, `invalid_token`, `snapshot_date_conflict`, `project_range_conflict`, `photo_required`, `photo_unprocessable`, `import_file_invalid`, `import_range_conflict`, `import_staging_expired`, `no_active_project`, `payload_too_large`, `rate_limited`, `internal_error`.

Status mapping: `400` validation and malformed input, `401` unauthenticated/invalid credentials, `403` forbidden and `email_unverified`, `404` not found, `409` all conflict codes, `413` payload too large, `422` `photo_unprocessable` and `import_file_invalid`, `429` rate limited, `500` internal.

`fields` keys are the shared validator's field names; values are the stable issue codes from `shared/src/metrics` and `shared/src/validation`, so the client renders messages next to the right input without parsing prose (`functional/03-snapshots.md` § Numeric input and validation).

Conflict codes carry the data the UI must show: `snapshot_date_conflict.details.snapshotId` + `date`; `project_range_conflict.details.blockingDates: DateString[]`; `import_range_conflict.details.blockingDates`.

## Session and accounts (`functional/02-accounts-projects-and-data.md`)

| Method & path | Body / result |
| --- | --- |
| `POST /api/auth/register` | `{username,email,password}` -> `201 {account}`; sets session cookie |
| `POST /api/auth/sign-in` | `{email,password}` -> `200 {account}` |
| `POST /api/auth/sign-out` | `-> 204`; clears cookie and session row |
| `GET /api/session` | `200 {account}` or `200 {account:null}` |
| `POST /api/auth/email-verification/confirm` | `{token}` -> `200 {account}` |
| `POST /api/auth/email-verification/resend` | `-> 202` |
| `POST /api/auth/password-reset/request` | `{email}` -> `202` (never reveals existence) |
| `POST /api/auth/password-reset/confirm` | `{token,password}` -> `200`; revokes other sessions |
| `PATCH /api/account/username` | `{username}` -> `200 {account}` |
| `PATCH /api/account/profile-visibility` | `{isPublic}` -> `200 {account}` |
| `POST /api/account/delete` | `{password,usernameConfirmation}` -> `204`; clears cookie |

`account` projection: `{ id, username, email, emailVerified, profilePublic, publicProfileUrl, hasProject, createdAt }`. `email` appears only in this authenticated projection and never in any public payload.

## Project (`functional/02` § Project setup, § Editing the active project)

| Method & path | Notes |
| --- | --- |
| `GET /api/project` | `200 {project}` or `404 no_active_project` |
| `POST /api/project` | `{name,startDate,durationDays}` -> `201 {project}`; `409` if one exists |
| `PATCH /api/project` | any subset of the three fields -> `200 {project}`; `409 project_range_conflict` with `blockingDates` |

`project` projection: `{ id, name, startDate, durationDays, firstDate, lastDate }`. Derived project-day values are never serialized; they are computed by the shared calendar module (`functional/07-import-export.md` § Round-trip requirement).

## Snapshots (`functional/03-snapshots.md`)

| Method & path | Notes |
| --- | --- |
| `GET /api/snapshots` | `200 {snapshots: Snapshot[]}` — the complete list, newest first, notes included, no pagination |
| `GET /api/snapshots/:snapshotId` | `200 {snapshot}` |
| `POST /api/snapshots` | multipart: `payload` (JSON snapshot input) + `photo` (file, required) -> `201 {snapshot}` |
| `PATCH /api/snapshots/:snapshotId` | multipart: `payload` + optional `photo` -> `200 {snapshot}` |
| `DELETE /api/snapshots/:snapshotId` | `-> 204` |

`Snapshot` projection: `{ id, date, weightKg, pullUps, pushUps, pistolSquatsLeft, pistolSquatsRight, runSeconds, notesMarkdown, photo: { id, url, width, height } | null, updatedAt }`.

Why the whole list in one call: a project is bounded by its duration (a thousand rows at owner scale), and every progress view in `functional/04-progress-views.md` needs the full set. One cached list keeps timeline, compare, and charts consistent after any mutation and removes pagination from the design.

Saving a snapshot whose date is taken returns `409 snapshot_date_conflict` with the occupying `snapshotId`; the server never merges or overwrites implicitly. `PATCH` without a `photo` part on a photo-less imported snapshot returns `409 photo_required`.

## Media

`GET /api/photos/:photoId` streams the processed JPEG. One URL space for owner and public access; authorization per `architecture/10-security-and-privacy.md`. Response: `Content-Type: image/jpeg`, `ETag`, `Cache-Control: private, max-age=0, must-revalidate`, `X-Robots-Tag: noindex, nofollow`. Photo ids are immutable, so a replaced photo yields a new URL.

## Public profile (`functional/06-public-experience-and-pwa.md`)

`GET /api/public/profiles/:username` -> `200 { username, project, snapshots }` while the profile is public, otherwise `404 not_found` with no distinction between private, missing, and deleted. The projection reuses the `project` and `Snapshot` shapes minus nothing but is produced by a dedicated serializer that cannot see account fields, so email, settings, and controls are structurally absent rather than filtered.

## Portability (`functional/07-import-export.md`)

| Method & path | Notes |
| --- | --- |
| `GET /api/export` | streams ZIP, `Content-Disposition: attachment; filename="ravifi-<username>-<YYYY-MM-DD>.zip"` |
| `POST /api/import/preview` | multipart `file` -> `200 { stagingId, expiresAt, preview }` |
| `POST /api/import/confirm` | `{ stagingId, conflictPolicy: 'skip' \| 'replace' }` -> `200 { result }` |

`preview` and `result` shapes are fixed in `architecture/08-import-export-pipeline.md`.

## Push (`functional/05-reminders.md`)

| Method & path | Notes |
| --- | --- |
| `GET /api/push/public-key` | `200 {publicKey}` |
| `GET /api/push/subscriptions` | `200 {subscriptions:[{id,endpoint,timeZone,enabled,createdAt}]}` |
| `PUT /api/push/subscriptions` | `{endpoint,keys:{p256dh,auth},timeZone}` -> `200 {subscription}`; upsert keyed by endpoint |
| `PATCH /api/push/subscriptions/:id` | `{enabled?,timeZone?}` -> `200 {subscription}` |
| `DELETE /api/push/subscriptions/:id` | `-> 204` |

The endpoint URL is the installation identity; `PUT` upsert is what makes re-subscription after a browser key rotation idempotent.

## Non-API routes served by the same process

`GET /` and every other non-`/api` path return the SPA shell; `/assets/*` are immutable hashed bundles; `/sw.js` is served with `Cache-Control: no-cache`; `/manifest.webmanifest`, `/robots.txt`, and icon files are served directly. Per-path response headers (CSP, robots) are set here, not in nginx, because the shell HTML is identical for all routes (`architecture/05-server-runtime.md`).
