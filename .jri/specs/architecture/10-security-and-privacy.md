---
summary: Password and token crypto, opaque server-side sessions, CSRF and CSP headers, three-layer noindex, account-scoped authorization and public projection isolation, rate limits, deletion transaction, and data minimization.
---

# Security and privacy

Requirements are in `functional/02-accounts-projects-and-data.md` (§ Authentication, § Account deletion) and `functional/06-public-experience-and-pwa.md` (§ Profile privacy, § Public-profile URL and discovery). This document fixes the primitives and the enforcement points.

## Credentials

- Passwords: `argon2id` (`argon2` package), `memoryCost 19456` KiB, `timeCost 2`, `parallelism 1`, encoded string stored in `accounts.password_hash`. Parameters live in one module and are recorded with the hash string, so raising them later is a rehash-on-verify path, not a migration.
- Sign-in compares with a constant-time verify and returns `invalid_credentials` for unknown email and wrong password alike.
- Single-use tokens (email verification, password reset): 32 random bytes, base64url, delivered in the link, stored only as SHA-256 in `account_tokens`. TTLs: verification 24 h, reset 1 h. Consumption sets `consumed_at`; an expired, consumed, or unknown token yields `invalid_token` and changes nothing.
- A completed password reset deletes all of the account's sessions except the one created by the reset flow.

## Sessions

- Opaque token: 32 random bytes, base64url; stored as SHA-256 in `sessions.token_hash`. No JWT — deletion must invalidate instantly (`functional/02` § Account deletion), which stateless tokens cannot do.
- Cookie `ravifi_session`: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, host-only, `Max-Age` from `RAVIFI_SESSION_TTL_DAYS` (30), rolling: `expires_at` extended and the cookie reissued when a request arrives more than a day after `last_seen_at`.
- Unverified accounts get a session (they must be able to complete verification) but the `RequireVerified` server guard rejects every project, snapshot, photo, import, export, and push route with `email_unverified` until `email_verified_at` is set (`functional/02` § Registration and verification).

## CSRF and origin

- `SameSite=Lax` plus a mandatory `X-Ravifi-Client: 1` header on every non-GET `/api` request; a custom header cannot be set by a cross-site form. Missing header -> `403 forbidden`.
- When `Origin` is present on a mutating request it must equal `RAVIFI_PUBLIC_ORIGIN`.
- No CORS headers are emitted anywhere; the API is same-origin only.

## Response headers

Set by the Node process for the SPA shell (`architecture/05-server-runtime.md`):

```
Content-Security-Policy: default-src 'self'; base-uri 'none'; object-src 'none';
  script-src 'self'; style-src 'self'; img-src 'self' blob: data:;
  font-src 'self'; connect-src 'self'; manifest-src 'self';
  frame-ancestors 'none'; form-action 'self'
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
Cross-Origin-Opener-Policy: same-origin
Strict-Transport-Security: max-age=31536000; includeSubDomains   (production)
Permissions-Policy: camera=(self), geolocation=(), microphone=()
```

No inline scripts or styles are allowed; the Vite build must emit external assets only. `img-src blob: data:` exists for local photo previews before upload.

`X-Robots-Tag: noindex, nofollow` is emitted on `/api/*` and on shell responses under the `/u/` prefix; the profile route additionally sets `<meta name="robots" content="noindex, nofollow">`, and `/robots.txt` disallows `/u/`. Together these are the three layers required by `functional/06` § Public-profile URL and discovery. No sitemap, directory, search, or listing endpoint may be added.

## Authorization enforcement points

1. **Account scoping in SQL.** Every read and write statement for projects, snapshots, photos, subscriptions, and stagings includes the owning account id in its `WHERE` clause. Repository methods take `accountId` as their first parameter; a method that cannot be scoped does not exist.
2. **Public projection is a separate serializer** with no access to account rows, so the never-public list of `functional/06` § Public-profile content is enforced by types rather than by filtering.
3. **Media authorization** is re-evaluated per request (`architecture/07-photos-and-media.md`), which is what makes a public->private switch effective immediately.
4. **Uniform 404** for private, missing, deleted, and obsolete profile URLs and photo ids.

## Rate limits

`@fastify/rate-limit` with per-route keys (client IP from the trusted proxy, plus the submitted identifier where relevant):

| Route | Limit |
| --- | --- |
| register | 5 / hour / IP |
| sign-in | 10 / 15 min / IP and / email |
| password-reset request | 3 / hour / email, 10 / hour / IP |
| verification resend | 3 / hour / account |
| import preview, export | 10 / hour / account |
| photo upload | 60 / hour / account |
| all other `/api` | 600 / 15 min / IP |

Exceeding a limit returns `429 rate_limited` with `Retry-After`. nginx sets `X-Forwarded-For` and Fastify runs with `trustProxy` limited to the loopback proxy.

## Account deletion

The destructive flow of `functional/02` § Account deletion is served by one endpoint that, in a single transaction, re-verifies the password, checks the typed username against `accounts.username`, deletes the account row (cascading project, snapshots, photos rows, sessions, tokens, subscriptions, schedule rows, stagings), collects the photo paths, commits, then unlinks the files and clears the session cookie. Because reminder rows cascade, delivery for that account stops with the same commit.

No tombstone or archive table is written; nothing in the live service can reactivate the account, and backup archives are never used selectively for recovery (`architecture/12-operations-and-deployment.md`).

## Data minimization

Email appears only in the authenticated account projection and in outbound transactional mail. Logs redact it (`architecture/05-server-runtime.md`). Photo EXIF, including GPS, is stripped during processing (`architecture/07-photos-and-media.md`). No analytics, tracking, or third-party script is part of the client bundle; the CSP forbids adding one accidentally.
