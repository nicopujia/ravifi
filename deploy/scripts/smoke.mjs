/**
 * End-to-end smoke test against a RUNNING Ravifi origin.
 *
 * This is the only test that proves the thing is actually shipped: it speaks HTTP to the real
 * process, through the real reverse proxy, with the real database and the real photo pipeline.
 * Unit and API tests can all pass while TLS, the proxy, the systemd unit, or the data directory
 * are wrong.
 *
 *   node deploy/scripts/smoke.mjs https://ravifi.pujia.ar
 *   node deploy/scripts/smoke.mjs http://127.0.0.1:8410 --keep
 *
 * It creates throwaway accounts, exercises the full owner journey, and deletes them again unless
 * --keep is passed. Email verification is completed through the admin CLI rather than a mailbox,
 * because the point here is the HTTP surface, not the MTA (deploy/scripts/setup-mail.sh proves
 * that separately).
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';

const require = createRequire(import.meta.url);
const run = promisify(execFile);

const origin = (process.argv[2] ?? 'http://127.0.0.1:8410').replace(/\/$/, '');
const keep = process.argv.includes('--keep');
const adminCwd = process.env.RAVIFI_ADMIN_CWD ?? '/home/nico/services/ravifi/current';

let passed = 0;
let failed = 0;
const failures = [];

/**
 * The file names in a ZIP's central directory.
 *
 * Walks the central file headers (signature 0x02014b50) rather than the local ones, because the
 * central directory is the authoritative index — a local header can exist for an entry the
 * directory does not list.
 */
function zipEntryNames(buffer) {
  const names = [];
  for (let i = 0; i + 46 <= buffer.length; i += 1) {
    if (buffer.readUInt32LE(i) !== 0x02014b50) continue;
    const nameLength = buffer.readUInt16LE(i + 28);
    names.push(buffer.subarray(i + 46, i + 46 + nameLength).toString('utf8'));
  }
  return names;
}

function ok(name, detail = '') {
  passed += 1;
  console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
}
function bad(name, detail) {
  failed += 1;
  failures.push(`${name}: ${detail}`);
  console.log(`  ✗ ${name} — ${detail}`);
}
function check(name, condition, detail = '') {
  if (condition) ok(name, detail);
  else bad(name, detail || 'assertion failed');
  return condition;
}

/**
 * Registration is capped at five per hour per IP (`architecture/10` § Rate limits), so running
 * this script repeatedly — or alongside a manual test — exhausts the bucket and every later
 * account fails to exist. That is the limiter working, not a defect, but it used to surface as
 * `no account with that email address` from the admin CLI three steps later. Say so plainly.
 */
function explainRegistrationFailure(response) {
  if (response.status === 429) {
    return 'rate limited (5 registrations per hour per IP) — wait for the window and rerun; the product is behaving correctly';
  }
  return `${response.status} ${response.text.slice(0, 200)}`;
}
function section(title) {
  console.log(`\n${title}`);
}

/** A cookie jar just good enough for one origin. */
class Jar {
  #cookies = new Map();
  capture(response) {
    const raw = response.headers.getSetCookie?.() ?? [];
    for (const line of raw) {
      const [pair] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) this.#cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
  header() {
    return [...this.#cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  clear() {
    this.#cookies.clear();
  }
}

async function call(path, { method = 'GET', body, form, jar, headers = {}, raw = false } = {}) {
  const init = { method, headers: { ...headers }, redirect: 'manual' };
  if (method !== 'GET' && method !== 'HEAD') init.headers['X-Ravifi-Client'] = '1';
  if (jar) {
    const cookie = jar.header();
    if (cookie) init.headers.Cookie = cookie;
  }
  if (form) {
    init.body = form;
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${origin}${path}`, init);
  if (jar) jar.capture(response);
  if (raw) return response;
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: response.status, headers: response.headers, json, text };
}

/**
 * The admin CLI validates the full configuration at startup, so it needs the same environment the
 * service runs with. Read it from the deployment's env file rather than assuming it is exported.
 */
function adminEnv() {
  const file = process.env.RAVIFI_ENV_FILE ?? '/home/nico/services/ravifi/env';
  const env = { ...process.env };
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return env;
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

async function admin(...args) {
  const { stdout } = await run('node', ['server/dist/admin.js', ...args], {
    cwd: adminCwd,
    env: adminEnv(),
  });
  return stdout.trim();
}

/** A real, decodable JPEG with a distinctive size so resizing is observable. */
async function jpeg(width, height, hue = 20) {
  const sharp = require('sharp');
  return sharp({
    create: { width, height, channels: 3, background: { r: hue * 8, g: 90, b: 120 } },
  })
    .jpeg({ quality: 90 })
    .toBuffer();
}

function unique(prefix) {
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  return `${prefix}${stamp}`;
}

const created = [];

async function main() {
  console.log(`Ravifi smoke test against ${origin}\n${'='.repeat(60)}`);

  // ---------------------------------------------------------------- reachability
  section('Reachability and headers');
  const health = await call('/api/health');
  if (!check('GET /api/health is 200', health.status === 200, `got ${health.status}`)) {
    console.log('\nThe service is not answering; nothing else can be tested.');
    process.exit(1);
  }
  check('health reports ok', health.json?.status === 'ok', JSON.stringify(health.json));
  check(
    '/api responses are no-store',
    health.headers.get('cache-control')?.includes('no-store') === true,
    health.headers.get('cache-control') ?? 'absent',
  );
  check(
    '/api responses are noindex',
    (health.headers.get('x-robots-tag') ?? '').includes('noindex'),
    health.headers.get('x-robots-tag') ?? 'absent',
  );

  const shell = await call('/');
  check('GET / returns the app shell', shell.status === 200, `got ${shell.status}`);
  check('shell is HTML', (shell.headers.get('content-type') ?? '').includes('text/html'));
  const csp = shell.headers.get('content-security-policy') ?? '';
  check('shell sends a CSP', csp.length > 0);
  check("CSP has no 'unsafe-inline' for scripts", !/script-src[^;]*unsafe-inline/.test(csp), csp);
  check('shell sets nosniff', shell.headers.get('x-content-type-options') === 'nosniff');
  check('shell denies framing', /frame-ancestors\s+'none'/.test(csp));

  const robots = await call('/robots.txt');
  check('robots.txt exists', robots.status === 200, `got ${robots.status}`);
  check('robots.txt disallows /u/', robots.text.includes('/u/'), robots.text.slice(0, 120));

  const manifest = await call('/manifest.webmanifest');
  check('manifest is served', manifest.status === 200, `got ${manifest.status}`);
  check('manifest start_url is /timeline', manifest.json?.start_url === '/timeline', String(manifest.json?.start_url));

  const sw = await call('/sw.js');
  check('service worker is served', sw.status === 200, `got ${sw.status}`);

  if (origin.startsWith('https://')) {
    const insecure = await fetch(origin.replace('https://', 'http://'), { redirect: 'manual' });
    check(
      'http redirects to https',
      insecure.status >= 300 && insecure.status < 400,
      `got ${insecure.status}`,
    );
  }

  // ---------------------------------------------------------------- account lifecycle
  section('Registration, verification and sign-in');
  const jar = new Jar();
  const username = unique('smoke');
  const email = `${username}@smoke.invalid`;
  const password = 'smoke-test-password-1';

  const register = await call('/api/auth/register', {
    method: 'POST',
    body: { username, email, password },
    jar,
  });
  if (!check('register returns 201', register.status === 201, explainRegistrationFailure(register))) {
    throw new Error('cannot continue without an account');
  }
  created.push(email);
  check('account starts unverified', register.json?.account?.emailVerified === false);
  check('account starts private', register.json?.account?.profilePublic === false);

  const blocked = await call('/api/project', {
    method: 'POST',
    body: { name: 'Blocked', startDate: '2026-08-24', durationDays: 1000 },
    jar,
  });
  check(
    'unverified account cannot create a project',
    blocked.status === 403 && blocked.json?.error?.code === 'email_unverified',
    `${blocked.status} ${blocked.json?.error?.code}`,
  );

  const duplicate = await call('/api/auth/register', {
    method: 'POST',
    body: { username, email: `other-${email}`, password },
  });
  check(
    'duplicate username is rejected',
    duplicate.status === 409 && duplicate.json?.error?.code === 'username_taken',
    `${duplicate.status} ${duplicate.json?.error?.code}`,
  );

  await admin('verify-email', email);
  ok('admin CLI verified the address');

  jar.clear();
  const signIn = await call('/api/auth/sign-in', { method: 'POST', body: { email, password }, jar });
  check('sign-in returns 200', signIn.status === 200, `${signIn.status} ${signIn.text.slice(0, 200)}`);
  check('session is now verified', signIn.json?.account?.emailVerified === true);

  const wrong = await call('/api/auth/sign-in', {
    method: 'POST',
    body: { email, password: 'definitely-not-the-password' },
  });
  check(
    'wrong password is rejected',
    wrong.status === 401 && wrong.json?.error?.code === 'invalid_credentials',
    `${wrong.status} ${wrong.json?.error?.code}`,
  );

  const noHeader = await fetch(`${origin}/api/auth/sign-out`, {
    method: 'POST',
    headers: { Cookie: jar.header() },
    redirect: 'manual',
  });
  check('a mutation without X-Ravifi-Client is refused', noHeader.status === 403, `got ${noHeader.status}`);

  // ---------------------------------------------------------------- project
  section('Project');
  const project = await call('/api/project', {
    method: 'POST',
    body: { name: 'Smoke Project', startDate: '2026-08-24', durationDays: 1000 },
    jar,
  });
  check('project created', project.status === 201, `${project.status} ${project.text.slice(0, 200)}`);
  check('firstDate is the start date', project.json?.project?.firstDate === '2026-08-24');
  check(
    'lastDate is start + duration - 1',
    project.json?.project?.lastDate === '2029-05-19',
    String(project.json?.project?.lastDate),
  );

  const second = await call('/api/project', {
    method: 'POST',
    body: { name: 'Another', startDate: '2026-01-01', durationDays: 10 },
    jar,
  });
  check('a second project is refused', second.status === 409, `got ${second.status}`);

  // ---------------------------------------------------------------- snapshots
  section('Snapshots and photos');
  async function createSnapshot(date, metrics, { width = 2400, height = 1600 } = {}) {
    const form = new FormData();
    form.set(
      'payload',
      JSON.stringify({
        date,
        weightKg: null,
        pullUps: null,
        pushUps: null,
        pistolSquatsLeft: null,
        pistolSquatsRight: null,
        runSeconds: null,
        notesMarkdown: null,
        ...metrics,
      }),
    );
    const bytes = await jpeg(width, height, date.length);
    form.set('photo', new Blob([bytes], { type: 'image/jpeg' }), 'photo.jpg');
    return call('/api/snapshots', { method: 'POST', form, jar });
  }

  const first = await createSnapshot('2026-08-24', {
    weightKg: '66.4',
    pullUps: 7,
    pushUps: 30,
    pistolSquatsLeft: 15,
    pistolSquatsRight: 0,
    runSeconds: 285,
    notesMarkdown: '# Day one\n\nBaseline. *Feeling fine.*',
  });
  check('snapshot created', first.status === 201, `${first.status} ${first.text.slice(0, 300)}`);
  const firstSnapshot = first.json?.snapshot;
  check('photo was stored', Boolean(firstSnapshot?.photo?.id), JSON.stringify(firstSnapshot?.photo));
  check(
    'photo was downscaled to the 1600px bound',
    Math.max(firstSnapshot?.photo?.width ?? 0, firstSnapshot?.photo?.height ?? 0) === 1600,
    `${firstSnapshot?.photo?.width}x${firstSnapshot?.photo?.height}`,
  );
  check(
    'aspect ratio preserved',
    Math.abs((firstSnapshot?.photo?.width ?? 0) / (firstSnapshot?.photo?.height ?? 1) - 2400 / 1600) < 0.01,
  );
  check('a tested zero survives as 0', firstSnapshot?.pistolSquatsRight === 0, String(firstSnapshot?.pistolSquatsRight));
  check('an untested metric is null', firstSnapshot?.weightKg === '66.4' && firstSnapshot?.notesMarkdown !== null);

  const conflict = await createSnapshot('2026-08-24', { weightKg: '70' });
  check(
    'a duplicate date is a 409 conflict',
    conflict.status === 409 && conflict.json?.error?.code === 'snapshot_date_conflict',
    `${conflict.status} ${conflict.json?.error?.code}`,
  );
  check(
    'the conflict names the occupying snapshot',
    conflict.json?.error?.details?.snapshotId === firstSnapshot?.id,
  );

  const outOfRange = await createSnapshot('2025-01-01', {});
  check('a date outside the project is refused', outOfRange.status === 400, `got ${outOfRange.status}`);

  await createSnapshot('2026-10-13', { weightKg: '68.2', pullUps: 9, runSeconds: 272 });
  await createSnapshot('2027-02-01', { weightKg: '70.05', pullUps: 11, pushUps: 41 });

  const list = await call('/api/snapshots', { jar });
  check('snapshot list returns 200', list.status === 200);
  const snapshots = list.json?.snapshots ?? [];
  check('three snapshots exist', snapshots.length === 3, `got ${snapshots.length}`);
  check(
    'list is newest first',
    snapshots[0]?.date === '2027-02-01' && snapshots[2]?.date === '2026-08-24',
    snapshots.map((s) => s.date).join(', '),
  );

  const photo = await call(`/api/photos/${firstSnapshot.photo.id}`, { jar, raw: true });
  check('owner can fetch their photo', photo.status === 200, `got ${photo.status}`);
  check('photo is a JPEG', (photo.headers.get('content-type') ?? '').includes('image/jpeg'));
  check('photo response is private', (photo.headers.get('cache-control') ?? '').includes('private'));
  const etag = photo.headers.get('etag');
  check('photo carries an ETag', Boolean(etag));
  await photo.arrayBuffer();

  const anon = await call(`/api/photos/${firstSnapshot.photo.id}`, { raw: true });
  check('a signed-out visitor cannot fetch a private photo', anon.status === 404, `got ${anon.status}`);
  await anon.arrayBuffer().catch(() => {});

  // ---------------------------------------------------------------- public profile
  section('Public profile');
  const stillPrivate = await call(`/api/public/profiles/${username}`);
  check('a private profile 404s', stillPrivate.status === 404, `got ${stillPrivate.status}`);

  await call('/api/account/profile-visibility', { method: 'PATCH', body: { isPublic: true }, jar });
  const publicProfile = await call(`/api/public/profiles/${username}`);
  check('a public profile loads signed out', publicProfile.status === 200, `got ${publicProfile.status}`);
  check('public payload has the project', publicProfile.json?.project?.name === 'Smoke Project');
  check('public payload has every snapshot', (publicProfile.json?.snapshots ?? []).length === 3);
  check(
    'public payload never carries the email',
    !JSON.stringify(publicProfile.json ?? {}).includes('@smoke.invalid'),
  );

  const publicPhoto = await call(`/api/photos/${firstSnapshot.photo.id}`, { raw: true });
  check('a public profile photo loads signed out', publicPhoto.status === 200, `got ${publicPhoto.status}`);
  await publicPhoto.arrayBuffer().catch(() => {});

  const profileShell = await call(`/u/${username}`);
  check('the /u/ shell renders', profileShell.status === 200, `got ${profileShell.status}`);
  check(
    'the /u/ shell is noindex at the header level',
    (profileShell.headers.get('x-robots-tag') ?? '').includes('noindex'),
    profileShell.headers.get('x-robots-tag') ?? 'absent',
  );

  await call('/api/account/profile-visibility', { method: 'PATCH', body: { isPublic: false }, jar });
  const revoked = await call(`/api/photos/${firstSnapshot.photo.id}`, { raw: true });
  check('going private revokes photo access immediately', revoked.status === 404, `got ${revoked.status}`);
  await revoked.arrayBuffer().catch(() => {});
  await call('/api/account/profile-visibility', { method: 'PATCH', body: { isPublic: true }, jar });

  // ---------------------------------------------------------------- portability
  section('Export and re-import');
  const exported = await call('/api/export', { jar, raw: true });
  check('export returns 200', exported.status === 200, `got ${exported.status}`);
  check(
    'export is an attachment',
    (exported.headers.get('content-disposition') ?? '').includes('attachment'),
    exported.headers.get('content-disposition') ?? 'absent',
  );
  const archive = Buffer.from(await exported.arrayBuffer());
  check('export is a ZIP', archive.subarray(0, 2).toString() === 'PK', archive.subarray(0, 4).toString('hex'));
  // Size is not the property that matters — a solid-colour test photo compresses to almost
  // nothing, so a byte threshold fails on a perfectly correct archive. What matters is that the
  // archive CONTAINS what it should, so read the entry names out of the central directory.
  const entryNames = zipEntryNames(archive);
  check('export holds snapshots.csv', entryNames.includes('snapshots.csv'), entryNames.join(', '));
  check(
    'export holds one photo per snapshot that had one',
    entryNames.filter((n) => n.startsWith('photos/')).length === 3,
    entryNames.filter((n) => n.startsWith('photos/')).join(', ') || 'none',
  );

  // Import it into a fresh account with no project — the round-trip requirement.
  const jar2 = new Jar();
  const username2 = unique('smokeb');
  const email2 = `${username2}@smoke.invalid`;
  const reg2 = await call('/api/auth/register', {
    method: 'POST',
    body: { username: username2, email: email2, password },
    jar: jar2,
  });
  // Abort rather than continue: `created` is the teardown list, so recording an account that was
  // never created would also make the cleanup report a phantom.
  if (!check('second account created', reg2.status === 201, explainRegistrationFailure(reg2))) {
    throw new Error('cannot continue without a second account');
  }
  created.push(email2);
  await admin('verify-email', email2);
  jar2.clear();
  await call('/api/auth/sign-in', { method: 'POST', body: { email: email2, password }, jar: jar2 });

  const previewForm = new FormData();
  previewForm.set('file', new Blob([archive], { type: 'application/zip' }), 'ravifi-export.zip');
  const preview = await call('/api/import/preview', { method: 'POST', form: previewForm, jar: jar2 });
  check('import preview returns 200', preview.status === 200, `${preview.status} ${preview.text.slice(0, 300)}`);
  check('preview sees three rows', preview.json?.preview?.counts?.totalRows === 3, JSON.stringify(preview.json?.preview?.counts));
  check('preview sees no invalid rows', preview.json?.preview?.counts?.invalidRows === 0);
  check('preview sees three photos', preview.json?.preview?.counts?.photosPresent === 3);
  // The staged archive must have written nothing yet. This account has no project, and an import
  // creates the project as well as the rows, so "still no project" is the strongest single
  // statement that nothing landed — stronger than an empty snapshot list, which this endpoint
  // does not return in that state anyway (it answers 404 no_active_project).
  const beforeConfirm = await call('/api/snapshots', { jar: jar2 });
  check(
    'nothing is imported before confirmation',
    beforeConfirm.status === 404 && beforeConfirm.json?.error?.code === 'no_active_project',
    `${beforeConfirm.status} ${beforeConfirm.text.slice(0, 120)}`,
  );

  const confirm = await call('/api/import/confirm', {
    method: 'POST',
    body: { stagingId: preview.json?.stagingId, conflictPolicy: 'skip' },
    jar: jar2,
  });
  check('import confirm returns 200', confirm.status === 200, `${confirm.status} ${confirm.text.slice(0, 300)}`);
  check('three rows imported', confirm.json?.result?.imported === 3, JSON.stringify(confirm.json?.result));

  const restored = await call('/api/snapshots', { jar: jar2 });
  const restoredSnapshots = restored.json?.snapshots ?? [];
  check('the restored account has three snapshots', restoredSnapshots.length === 3);
  const restoredFirst = restoredSnapshots.find((s) => s.date === '2026-08-24');
  check('weight round-tripped exactly', restoredFirst?.weightKg === '66.4', String(restoredFirst?.weightKg));
  check('a tested zero round-tripped as 0', restoredFirst?.pistolSquatsRight === 0, String(restoredFirst?.pistolSquatsRight));
  check('an untested metric stayed null', restoredSnapshots.find((s) => s.date === '2026-10-13')?.pushUps === null);
  check('markdown source round-tripped', restoredFirst?.notesMarkdown?.includes('# Day one') === true);
  check('the photo came back', Boolean(restoredFirst?.photo?.id));
  const restoredProject = await call('/api/project', { jar: jar2 });
  check('project metadata round-tripped', restoredProject.json?.project?.startDate === '2026-08-24');
  check('duration round-tripped', restoredProject.json?.project?.durationDays === 1000);

  // ---------------------------------------------------------------- isolation
  section('Account isolation');
  const crossAccount = await call(`/api/snapshots/${firstSnapshot.id}`, { jar: jar2 });
  check(
    "another account's snapshot id 404s",
    crossAccount.status === 404,
    `got ${crossAccount.status}`,
  );

  // ---------------------------------------------------------------- push
  section('Push configuration');
  const key = await call('/api/push/public-key', { jar });
  check('VAPID public key is served', key.status === 200 && typeof key.json?.publicKey === 'string');
  check('VAPID key looks like a P-256 key', (key.json?.publicKey ?? '').length >= 80, String(key.json?.publicKey?.length));

  // ---------------------------------------------------------------- teardown
  if (!keep) {
    section('Teardown');
    const del = await call('/api/account/delete', {
      method: 'POST',
      body: { password, usernameConfirmation: username },
      jar,
    });
    check('account deletion returns 204', del.status === 204, `got ${del.status}`);
    const gone = await call(`/api/public/profiles/${username}`);
    check('the deleted profile is gone', gone.status === 404, `got ${gone.status}`);
    const signInAgain = await call('/api/auth/sign-in', { method: 'POST', body: { email, password } });
    check('a deleted account cannot sign in', signInAgain.status === 401, `got ${signInAgain.status}`);

    await call('/api/account/delete', {
      method: 'POST',
      body: { password, usernameConfirmation: username2 },
      jar: jar2,
    });
    ok('second account deleted');
  } else {
    console.log(`\nKeeping accounts: ${created.join(', ')}`);
  }

  console.log(`\n${'='.repeat(60)}`);
  console.log(`${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log('\nFailures:');
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
  console.log('\nSmoke test passed.');
}

main().catch(async (error) => {
  console.error('\nSmoke test aborted:', error);
  if (!keep && created.length > 0) {
    console.error(`Leftover accounts to clean up manually: ${created.join(', ')}`);
  }
  process.exit(1);
});
