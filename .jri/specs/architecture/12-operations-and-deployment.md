---
summary: Single-host topology, nginx and systemd user service configuration, secrets, forward-only release procedure with health check and rollback, MTA arrangement, concrete backup schedule and retention with whole-service-only restore policy, and monitoring.
---

# Operations and deployment

One Linux host serves the production origin named in `functional/01-product-scope.md` § Service shape. Operational choices delegated by `functional/02-accounts-projects-and-data.md` § Backups and deletion retention are made concrete here.

## Topology

```
nginx :443/:80  (TLS, Let's Encrypt via certbot, HTTP->HTTPS redirect)
   proxy_pass http://127.0.0.1:8410       # ravifi node process
/home/nico/services/ravifi/
  releases/<UTC timestamp>/               # unpacked build output
  current -> releases/<timestamp>         # symlink
  data/                                   # RAVIFI_DATA_DIR, never inside a release
  env                                      # 0600 environment file
  backups/                                 # local staging for backup artifacts
```

The application listens on loopback only; TLS terminates in nginx. Static assets are served by the Node process rather than by nginx (`architecture/05-server-runtime.md`) so per-path security and robots headers stay in one place.

## nginx

`deploy/nginx/ravifi.conf`:

- `server_name` the production host; ACME challenge location for certbot renewal.
- `location / { proxy_pass http://127.0.0.1:8410; proxy_set_header Host $host; X-Forwarded-For; X-Forwarded-Proto; }`.
- `client_max_body_size 512m` and `proxy_request_buffering off` for photo and archive uploads.
- `proxy_buffering off` and `proxy_read_timeout 600s` on `/api/export` and `/api/import/` so streamed archives are not buffered to disk by the proxy.
- No caching layer. Media responses are per-request authorized (`architecture/07-photos-and-media.md`); adding a proxy cache would break the immediate effect of a privacy change.

## Process management

systemd **user** service `ravifi.service` (with `loginctl enable-linger`):

- `WorkingDirectory=/home/nico/services/ravifi/current`, `EnvironmentFile=/home/nico/services/ravifi/env`, `ExecStart=/home/linuxbrew/.linuxbrew/bin/node server/dist/index.js`.
- `Restart=always`, `RestartSec=2`, `TimeoutStopSec=30` (matching graceful shutdown), `StandardOutput=journal`.
- One instance. `ravifi.service` must never be templated or scaled: the SQLite writer and the reminder scheduler assume exclusivity (`architecture/00-overview.md`, `architecture/09-reminders-and-push.md`).

Every deploy and backup script invokes node by **absolute path** (`/home/linuxbrew/.linuxbrew/bin/node`,
the only Node on the host, currently v26). Build and runtime must use the same Node: a mismatch once
made the compiled `better_sqlite3.node` unloadable and silently broke `ravifi-backup.service` for
13 consecutive days (2026-08-20 to 2026-09-01) before it was noticed.

## Secrets and environment

`/home/nico/services/ravifi/env` holds the variables of `architecture/05-server-runtime.md`, including the VAPID key pair and SMTP URL. It is not in the repository and is included in the backup set (losing the VAPID private key silently breaks every existing push subscription).

## Release procedure

`deploy/deploy.sh`, idempotent and rerunnable:

1. Build from a clean checkout (`npm ci && npm run build`); artifacts are `server/dist`, `client/dist`, `package*.json`, production `node_modules` (native `better-sqlite3` and `sharp` built on the target Node major).
2. Upload into `releases/<UTC timestamp>/`.
3. `npm run migrate` against `RAVIFI_DATA_DIR` — migrations run before the new code serves traffic; the startup runner is the safety net, not the plan.
4. Repoint `current` and `systemctl --user restart ravifi`.
5. Health check `GET /api/health` (returns build id, schema version, `ok`); on failure repoint `current` to the previous release and restart.

Forward-only migrations mean a rollback of code is safe while a rollback of schema is not; a migration that removes or rewrites data must therefore ship in a release of its own.

## Mail

A local MTA (Postfix) listens on loopback and relays outbound transactional mail for the configured sender domain, with SPF, DKIM (OpenDKIM), and DMARC records published for it. The application only knows `RAVIFI_SMTP_URL`; swapping the MTA or moving to a relay is a configuration change, not a code change. Mail is limited to the essential messages of `functional/02-accounts-projects-and-data.md` § Registration and verification — there is no mailing list, no reminder mail, and no template that could become one.

## Backups and retention

`deploy/backup.sh` on a systemd user timer, daily at 03:30 host local time:

1. `VACUUM INTO` a consistent copy of the database into `backups/db/ravifi-<date>.db` (safe with WAL and a live writer), then compress.
2. `rsync --link-dest` the previous photo snapshot to produce a hard-linked incremental copy of `data/photos` into `backups/photos/<date>/`.
3. Include the environment file and `deploy/` configuration.
4. Copy the day's artifacts off-host to a distinct storage location; a backup that only exists on the same disk does not count.
5. Prune: 14 daily, 8 weekly, 6 monthly. Deleted-account data therefore ages out within about six months.
6. Weekly restore verification: restore the newest database copy into a scratch directory, run the migration runner, and assert table counts and a random photo's presence.

`docs/data-retention.md` is the single written statement of this schedule and retention window, published at `/docs/data-retention` (`architecture/06-client-architecture.md`), which is how the documentation obligation in `functional/02` § Backups and deletion retention is met.

**Restores are whole-service only.** No procedure exists, and none may be written, for extracting one account from an archive; a disaster restore replays the entire snapshot, and any account deleted after that snapshot must be re-deleted by the same script that verifies the restore, so a previously deleted account is never available as an active account again.

## Monitoring

What is watched, in ascending order of importance: `ravifi.service` active state, `/api/health` from the host's timer with mail on failure, disk free on the data volume, daily backup success, and the count of `reminder_schedule` rows in `failed` state. No external monitoring service or agent is introduced; alerts go to the configured support address.
