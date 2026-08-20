/**
 * Shared helpers for the end-to-end specs.
 *
 * The specs drive a real browser against a real built server, so anything they need from outside
 * the browser — a verification token, a photo file — comes from the mail sink on disk or is
 * generated here, never stubbed.
 */
import { readdirSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
// sharp is hoisted to the workspace root by npm, so the specs can reach the server's copy and
// generate a genuine JPEG rather than a byte string that only looks like one.
import sharp from 'sharp';

/**
 * The suite's `test`, which every spec imports instead of `@playwright/test`'s.
 *
 * `architecture/10` § Rate limits caps registration at five attempts per hour *per IP*, and the
 * server is reached over loopback with `trustProxy: 'loopback'`, so a single suite run would
 * exhaust the bucket on its sixth registering test and every later file would fail with
 * `rate_limited`. Each test therefore speaks from its own forwarded address. The limiter itself
 * is left exactly as production runs it — it is still enforced, just not shared between
 * unrelated tests, the same way two real phones do not share a bucket.
 */
let ipCounter = 0;
export const test = base.extend({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, testInfo) => {
    ipCounter += 1;
    const n = ipCounter;
    const ip = `10.${testInfo.workerIndex % 256}.${(n >> 8) % 256}.${n % 256}`;
    await use({ ...extraHTTPHeaders, 'x-forwarded-for': ip });
  },
});

export { expect };


/**
 * Where `e2e/server.mjs` writes each outgoing message instead of opening an SMTP connection.
 * Playwright runs as a sibling process, so the path is read from the file the server publishes.
 */
function mailDir(): string {
  // Several runs can share this checkout, so the file is keyed by port first and only then by
  // the legacy shared name; a stale file for another port is skipped rather than believed.
  const port = String(process.env.RAVIFI_E2E_PORT ?? 8411);
  for (const name of [`.runtime.${port}.json`, '.runtime.json']) {
    let runtime: { mailDir: string; port?: string | number };
    try {
      runtime = JSON.parse(readFileSync(join(import.meta.dirname, name), 'utf8')) as {
        mailDir: string;
        port?: string | number;
      };
    } catch {
      continue;
    }
    if (runtime.port !== undefined && String(runtime.port) !== port) continue;
    return runtime.mailDir;
  }
  throw new Error(`no e2e runtime file describes the mail sink for port ${port}`);
}

export interface SinkMessage {
  to: string;
  subject: string;
  text: string;
  tokenLink?: string;
}

/** Every message the server has written so far, newest last. */
export function sentMail(): SinkMessage[] {
  let names: string[];
  try {
    names = readdirSync(mailDir()).filter((n) => n.endsWith('.json')).sort();
  } catch {
    return [];
  }
  return names.map((name) => JSON.parse(readFileSync(join(mailDir(), name), 'utf8')) as SinkMessage);
}

/**
 * The single-use link most recently mailed to an address. Polls, because the server writes the
 * file after the HTTP response the browser is already reacting to.
 */
export async function waitForTokenLink(email: string, timeoutMs = 10_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const match = sentMail()
      .filter((m) => m.to.toLowerCase() === email.toLowerCase())
      .reverse()
      .find((m) => m.tokenLink);
    if (match?.tokenLink) return match.tokenLink;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`no token link was mailed to ${email} within ${timeoutMs}ms`);
}

/** A path on the app origin, from an absolute link in a mail message. */
export function pathOf(link: string): string {
  const url = new URL(link);
  return `${url.pathname}${url.search}`;
}

let counter = 0;
export function uniqueUser(prefix = 'e2e'): { username: string; email: string; password: string } {
  counter += 1;
  const username = `${prefix}${Date.now().toString(36)}${counter}`;
  return { username, email: `${username}@example.test`, password: 'an-end-to-end-password' };
}

/**
 * A real JPEG on disk for the file chooser.
 *
 * Photos are the one input that cannot be faked: `lib/photo.ts` decodes the file with
 * createImageBitmap and re-encodes it through a canvas before upload, so a byte string that merely
 * looks like a JPEG would fail to decode and the form would refuse to save. sharp is already a
 * dependency of the server workspace, so a genuine image costs nothing.
 */
export async function fixturePhotoPath(width = 1200, height = 1600, seed = 1): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'ravifi-e2e-photo-'));
  const file = join(dir, `photo-${seed}.jpg`);
  const buffer = await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: (seed * 37) % 256, g: (seed * 91) % 256, b: 140 },
    },
  })
    .jpeg({ quality: 90 })
    .toBuffer();
  writeFileSync(file, buffer);
  return file;
}

/** Registers, verifies by following the mailed link, and leaves the browser signed in. */
export async function registerAndVerify(
  page: Page,
  account: { username: string; email: string; password: string },
): Promise<void> {
  await page.goto('/create-account');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Email address').fill(account.email);
  await page.getByLabel(/^Password/).fill(account.password);
  await page.getByRole('button', { name: /create account/i }).click();

  const link = await waitForTokenLink(account.email);
  await page.goto(pathOf(link));
  // The app must not claim verification before the server confirms it.
  await expect(page.getByText(/verified|set up your project|project/i).first()).toBeVisible({
    timeout: 15_000,
  });
}

/** Creates the active project through the setup form. */
export async function createProject(
  page: Page,
  options: { name?: string; startDate?: string; durationDays?: number } = {},
): Promise<void> {
  await page.goto('/setup');
  await page.getByLabel('Project name').fill(options.name ?? 'End-to-end Project');
  await page.getByLabel('Start date').fill(options.startDate ?? '2026-01-01');
  await page.getByLabel('Duration').fill(String(options.durationDays ?? 1000));
  await page.getByRole('button', { name: /create|save|start/i }).first().click();
  await page.waitForURL(/\/timeline/, { timeout: 15_000 });
}

/** Fills and saves a snapshot, including the required photo. */
export async function createSnapshot(
  page: Page,
  options: { date: string; weight?: string; pullUps?: string; runTime?: string; notes?: string },
): Promise<void> {
  await page.goto('/snapshots/new');
  // The picker renders two hidden file inputs (camera, then library); drive the library one.
  await page
    .locator('input[type="file"]')
    .nth(1)
    .setInputFiles(await fixturePhotoPath(1200, 1600, options.date.length));
  await page.getByLabel('Snapshot date').fill(options.date);
  // `!== undefined`, never truthiness: '0' is a deliberate tested zero, not an absent value.
  if (options.weight !== undefined) await page.getByLabel('Weight').fill(options.weight);
  if (options.pullUps !== undefined) await page.getByLabel('Pull-ups').fill(options.pullUps);
  if (options.runTime !== undefined) await page.getByLabel('1 km run time').fill(options.runTime);
  if (options.notes !== undefined) await page.getByLabel('Notes').fill(options.notes);
  // The submit button is 'Save snapshot' when creating and 'Save changes' when editing.
  await page.getByRole('button', { name: /^save (snapshot|changes)$/i }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/new'), { timeout: 20_000 });
}
