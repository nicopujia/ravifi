# Ravifi

An occasional journal for physical progress, live at **[ravifi.pujia.ar](https://ravifi.pujia.ar)**.

One entry — a *snapshot* — is a body photo taken on one day, together with whichever of a fixed
set of measurements you tested that day: weight, chest-to-bar pull-ups, strict push-ups, pistol
squats per leg, and a 1 km run time. The fields never change, so logging asks you for no
decisions. A timeline, side-by-side comparisons and per-measurement charts are what you look at
afterwards.

It is built for entries made now and then rather than every day. There are no streaks, no
missing-day warnings, and the only reminder it will ever send is one every 50 project days.

Two rules shape most of the code:

- **Blank is not zero.** A test you did not do produces no chart point and no comparison
  difference. A tested zero is recorded as zero and stays distinguishable from a blank everywhere,
  including through a CSV round trip.
- **A project gives every date a day number.** A project is a name, a start date and a duration in
  whole days, so a snapshot is "Day 237 of 1000" as well as a calendar date.

## Specification

The functional and architecture specifications in [`.jri/specs`](.jri/specs) were generated with
**[Just Ralph It](https://justralph.it)**, which interviews you about your idea and then writes the
specs to build it from. They are the source of truth for this codebase, not a description written
after the fact — comments throughout the source cite the section they implement.

## Stack

TypeScript everywhere, strict, ESM only, Node 22+.

| | |
|---|---|
| Client | React 19, Vite 6, React Router 7, TanStack Query 5, CSS Modules, installable PWA |
| Server | Fastify 5, SQLite via better-sqlite3 (WAL), argon2id, sharp, web-push |
| Shared | Domain core used by both sides: calendar maths, validation, CSV format |
| Tests | Vitest (unit and API), Playwright (mobile Chromium and WebKit) |
| Host | Caddy in front of a loopback service, systemd user units, Let's Encrypt |

Exact decimals are stored as text and computed with `BigInt`, so a weight round-trips character for
character. Calendar maths uses proleptic Gregorian epoch-day arithmetic rather than `Date`.

## Layout

```
shared/    domain core shared by client and server
server/    Fastify API, SQLite repositories, media pipeline, jobs
client/    React PWA
e2e/       Playwright specs, run against a real build
deploy/    Caddy config, systemd units, deploy and backup scripts
docs/      user-facing docs served by the app
.jri/      the specifications this was built from
```

## Running it

```sh
npm install
npm run build        # the server's watch mode runs the built output
npm run dev          # client on :5173, API on :8410
```

The server reads its configuration from the environment (`RAVIFI_DATA_DIR`, `RAVIFI_PUBLIC_ORIGIN`,
`RAVIFI_SMTP_URL`, the VAPID key pair, and a few limits — see `server/src/config.ts`). For local
work `RAVIFI_SMTP_URL` accepts `memory:` or `sink:<dir>`, which write mail to disk instead of
sending it.

```sh
npm run typecheck
npm test             # unit and API tests
npm run test:e2e     # Playwright; builds first, then drives a real browser
npm run lint
```

Two optional settings let one person who already has their own login service skip the sign-in form.
Set both or neither; without them the feature does not exist.

- `RAVIFI_ADMIN_VERIFY_URL`: an `http://` address that answers `204` when the `__Secure-pujia_sso`
  cookie it is sent belongs to that person. Any other answer means no. Keep it on the same machine.
- `RAVIFI_ADMIN_ACCOUNT_ID`: the id of their verified Ravifi account, as printed by
  `npm run admin -- list-accounts`.

Opening `/api/auth/admin` then signs that person in to that account, and sends anyone else to the
sign-in page.

`npm run admin` exposes account maintenance (verify an address, delete an account).

## Deploying

`deploy/scripts/` holds the whole host setup: Caddy, systemd user units, outbound mail, backups.
`deploy.sh` builds, stages a release, migrates, repoints `current`, restarts and health-checks,
rolling back if the new release does not come up. It refuses to build from a dirty working tree, so
every release maps to a commit — which `GET /api/health` then reports.

`deploy/scripts/smoke.mjs` is the test that proves it is actually shipped: ~84 assertions over HTTP
against a running origin, through the real proxy and database, covering registration, verification,
photos, public profiles, a full export/import round trip, account isolation and deletion.

## History

This is a rewrite. The original Ravifi was an abandoned Flutter and Supabase mobile app; it lives on
the [`legacy`](../../tree/legacy) branch and is written up
[here](https://nicolaspujia.com/ravifi). The two share an idea and a name, and no code.

## License

[MIT](LICENSE) © Nicolás Pujia
