---
summary: Client route table and URL decisions, TanStack Query cache and invalidation rule, single fetch client with offline error distinction, dirty-form guard, viewer-capability view reuse, safe markdown, docs pages, and PWA/service-worker setup.
---

# Client architecture

A single React SPA that serves the landing page, the authenticated app, and public profiles from one bundle. Behavior comes from `functional/04-progress-views.md`, `functional/06-public-experience-and-pwa.md`, and `functional/08-visual-design-and-theming.md`.

## Route table

Fixed because URLs are user-visible and cheap only before they exist:

```
/                         landing (unauthenticated)
/docs/install             PWA installation guidance
/docs/csv-format          public CSV/ZIP format documentation
/docs/data-retention      backup-retention statement
/sign-in
/create-account
/verify-email             token landing + resend
/forgot-password
/reset-password           token landing
/setup                    project setup (verified, no project)
/timeline                 authenticated home
/snapshots/new
/snapshots/:date          detail
/snapshots/:date/edit
/compare
/charts
/settings                 index: project, profile visibility, reminders, account
/settings/project
/settings/profile
/settings/reminders
/settings/portability     export + import preview/confirm
/settings/account         username change, deletion flow
/u/:username              public profile timeline
/u/:username/day/:date    public snapshot detail
/u/:username/compare
/u/:username/charts
```

Decisions:

- **Snapshots are addressed by date** in URLs (unique per project by `functional/01-product-scope.md` § Snapshot domain), while the API uses ids; route components resolve the id from the cached list.
- **Public profiles live under `/u/`**, keeping the username namespace disjoint from app routes forever and giving the server one prefix to mark `noindex` (`functional/06` § Public-profile URL and discovery).
- `start_url` of the installed app is `/timeline`; unauthenticated visitors landing there are redirected to `/sign-in`.
- Guards are composable wrappers: `RequireSession`, `RequireVerified`, `RequireProject` (redirecting to `/setup`), applied in the route table rather than inside feature components.

## Data layer

TanStack Query is the only cache. Query keys are exported from `shared/src/api` (`QUERY_KEYS`): `['session']`, `['project']`, `['snapshots']`, `['publicProfile', username]`, `['pushSubscriptions']`.

- Every snapshot/project/import mutation invalidates `['project']` and `['snapshots']`; that single rule satisfies "all progress views update" in `functional/04` § Primary navigation, so no view refetches on its own.
- Queries: `staleTime` 30 s, `retry` 1, `refetchOnWindowFocus` true. Mutations: `retry: false` — a failed write must surface, never silently repeat.
- No persisted query cache, no offline mutation queue, no optimistic updates for server-owned state (`functional/06` § Connectivity and offline state).

`lib/api.ts` is the only place that calls `fetch`:

- same-origin, `credentials: 'same-origin'`, `X-Ravifi-Client: 1` on non-GET;
- parses the error envelope into `ApiError { status, code, message, fields, details }`;
- throws `NetworkError` when `fetch` itself rejects or the browser reports offline, which is how the UI tells "cannot reach the server" from "server said no".

## Connectivity surface

`lib/connectivity.ts` exposes `useConnectivity()` combining `navigator.onLine`, `online`/`offline` events, and the most recent `NetworkError`. A single `<OfflineBanner>` in the app frame renders the offline state with text (not colour alone), and `useConnectivity` is what disables server-dependent actions. Components never read `navigator.onLine` directly.

## Forms and the dirty guard

- No form library. Each form keeps a value object, a `pristine` copy, and derives `isDirty` by comparison including the selected photo blob identity (`functional/03-snapshots.md` § Explicit save and unsaved changes).
- Validation calls the shared zod schema on submit and on blur; server `fields` are merged into the same error map so no message is written twice.
- `useDirtyGuard(isDirty)` registers a `beforeunload` handler and a React Router blocker, and exposes `confirmDiscard()` for in-app navigation, including the "open the existing snapshot for this date" path.
- A save that fails leaves the form state untouched and dirty.

## Reused view components

`features/timeline`, `features/snapshot/detail`, `features/compare`, and `features/charts` are written once and consume a `ViewerContext`:

```ts
type Viewer =
  | { kind: 'owner'; project: Project; snapshots: Snapshot[] }
  | { kind: 'public'; username: string; project: Project; snapshots: Snapshot[] };
```

Owner-only actions are rendered by owner-scoped containers, so a public route cannot accidentally mount them (`functional/06` § Public-profile content). Rendering logic for project-day labels, deltas, and chart series comes from `@ravifi/shared`, never from local component code.

## Markdown rendering

`lib/markdown.ts` builds one configured `markdown-it` instance (`html: false`, `linkify: false`), overrides link validation to allow only `http`, `https`, and `mailto`, adds `rel="noopener noreferrer nofollow"` to links, and passes output through DOMPurify before it is injected. Every rendered note in the product goes through this module; the stored source is what round-trips to the editor (`functional/03-snapshots.md` § Notes and safe Markdown).

## Documentation pages

`content/` components import files from `docs/*.md` with Vite's `?raw` and render them through `lib/markdown.ts`. The CSV column table on `/docs/csv-format` is rendered from `V1_COLUMNS` in `@ravifi/shared`, not from prose, so the published format cannot drift from the codec (`functional/07-import-export.md` § Public format documentation).

## PWA shell

- `vite-plugin-pwa` in `injectManifest` mode; the worker source is `client/src/sw.ts` so push and notification-click handlers live beside the caching strategy.
- Precache: app shell (`index.html`, hashed assets, icons, fonts) and the docs routes' chunks. Runtime strategy: `NetworkOnly` for `/api/*` and `/api/photos/*`; navigations fall back to the precached shell when offline. No API or media response is ever cached (`functional/06` § Connectivity and offline state).
- Manifest: `name`/`short_name` `Ravifi`, `display: standalone`, `scope: /`, `start_url: /timeline`, `theme_color` per token, 192/512 and maskable icons.
- `lib/install.ts` captures `beforeinstallprompt` and exposes `{ canPrompt, prompt() }`; `/docs/install` renders the native action when available and platform instructions otherwise.
- `lib/push.ts` owns registration, permission querying, subscribe/unsubscribe, and reporting the installation's IANA time zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`) on subscribe and on every app start (`architecture/09-reminders-and-push.md`).

## Photo capture

`lib/photo.ts` is the client half of the canonical image pipeline in `architecture/07-photos-and-media.md`; UI code receives `{ blob, previewUrl, width, height }` or a `PhotoProcessingError` and never touches canvases itself.
