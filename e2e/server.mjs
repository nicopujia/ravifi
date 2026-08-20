// Boots the built server for Playwright against a throwaway data directory and a mail sink,
// so end-to-end runs never touch the production database and never reach a real SMTP server.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const root = resolve(import.meta.dirname, '..');
const dataDir = await mkdtemp(join(tmpdir(), 'ravifi-e2e-'));
const mailDir = join(dataDir, 'mail');
await mkdir(mailDir, { recursive: true });

const port = process.env.RAVIFI_E2E_PORT ?? '8411';

// Config validation refuses to start without a VAPID pair, and a fresh pair per run keeps e2e
// from ever reusing production keys by accident.
const vapid = require('web-push').generateVAPIDKeys();

const child = spawn(process.execPath, [join(root, 'server/dist/index.js')], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    RAVIFI_ENV: 'test',
    RAVIFI_HOST: '127.0.0.1',
    RAVIFI_PORT: port,
    RAVIFI_PUBLIC_ORIGIN: `http://127.0.0.1:${port}`,
    RAVIFI_DATA_DIR: dataDir,
    RAVIFI_CLIENT_DIST: join(root, 'client/dist'),
    // `sink:` makes the Mailer write each message to a file instead of opening an SMTP
    // connection, which is how the e2e specs read verification and reset links.
    RAVIFI_SMTP_URL: `sink:${mailDir}`,
    RAVIFI_MAIL_FROM: 'Ravifi <ravifi@example.test>',
    RAVIFI_SUPPORT_EMAIL: 'support@example.test',
    RAVIFI_VAPID_PUBLIC_KEY: vapid.publicKey,
    RAVIFI_VAPID_PRIVATE_KEY: vapid.privateKey,
    RAVIFI_VAPID_SUBJECT: 'mailto:support@example.test',
    RAVIFI_LOG_LEVEL: 'warn',
    RAVIFI_E2E_MAIL_DIR: mailDir,
  },
});

const cleanup = async () => {
  child.kill('SIGTERM');
  await rm(dataDir, { recursive: true, force: true }).catch(() => {});
};
process.on('SIGTERM', () => void cleanup().then(() => process.exit(0)));
process.on('SIGINT', () => void cleanup().then(() => process.exit(0)));
child.on('exit', (code) => void cleanup().then(() => process.exit(code ?? 0)));

// The Playwright process is a sibling, not a child, so it cannot inherit these paths. Publish
// them to a file next to the specs; e2e/helpers.ts reads it to find the mail sink.
const runtime = JSON.stringify({ dataDir, mailDir, port }, null, 2);
await writeFile(join(import.meta.dirname, '.runtime.json'), runtime, 'utf8');
// Also keyed by port, so two runs of this checkout cannot read each other's mail sink.
await writeFile(join(import.meta.dirname, `.runtime.${port}.json`), runtime, 'utf8');

console.log(`[e2e] data dir ${dataDir}`);
console.log(`[e2e] mail sink ${mailDir}`);
