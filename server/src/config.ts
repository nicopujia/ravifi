/**
 * Environment parsing and validation (`architecture/05-server-runtime.md` § Configuration).
 *
 * One module, validated with zod: a missing or invalid variable aborts the process before the
 * listener opens, so a half-configured server never accepts a request.
 */

import { isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import type { Config } from './types.js';

/** Thrown by {@link loadConfig}; `index.ts` prints the message and exits non-zero. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

/**
 * Defaults are exactly the table in `architecture/05-server-runtime.md` § Configuration, except that
 * the three `RAVIFI_VAPID_*` settings are optional. The two `RAVIFI_ADMIN_*` settings are an
 * operator option outside that table.
 */
const envSchema = z.object({
  RAVIFI_ENV: z.enum(['development', 'test', 'production']).default('development'),
  RAVIFI_HOST: z.string().min(1).default('127.0.0.1'),
  RAVIFI_PORT: z.coerce.number().int().min(0).max(65535).default(8410),
  RAVIFI_PUBLIC_ORIGIN: z.string().url(),
  RAVIFI_DATA_DIR: z.string().min(1),
  RAVIFI_CLIENT_DIST: z.string().min(1).default('client/dist'),
  RAVIFI_SMTP_URL: z.string().min(1),
  RAVIFI_MAIL_FROM: z.string().min(1),
  RAVIFI_SUPPORT_EMAIL: z.string().min(3),
  RAVIFI_MAX_PHOTO_BYTES: z.coerce.number().int().positive().default(26_214_400),
  RAVIFI_MAX_IMPORT_BYTES: z.coerce.number().int().positive().default(536_870_912),
  RAVIFI_SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  RAVIFI_LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  RAVIFI_ADMIN_VERIFY_URL: z
    .string()
    .url()
    .startsWith('http://', 'Must be an http:// URL')
    .optional(),
  RAVIFI_ADMIN_ACCOUNT_ID: z.string().min(1).optional(),
  // The shapes `npx web-push generate-vapid-keys` prints. A wrong key would otherwise stay unnoticed
  // until the first reminder failed. The messages never repeat the value.
  RAVIFI_VAPID_PUBLIC_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{87}$/, 'Must be a VAPID public key')
    .optional(),
  RAVIFI_VAPID_PRIVATE_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/, 'Must be a VAPID private key')
    .optional(),
  RAVIFI_VAPID_SUBJECT: z
    .string()
    .regex(/^(?:mailto:|https:\/\/)\S+$/, 'Must be a mailto: or https:// address')
    .optional(),
});

/** Half of an option is a mistake, never a quieter way to turn it off. */
const checkedEnvSchema = envSchema.superRefine((env, ctx) => {
  const { RAVIFI_ADMIN_VERIFY_URL: url, RAVIFI_ADMIN_ACCOUNT_ID: id } = env;
  if ((url === undefined) !== (id === undefined)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [url === undefined ? 'RAVIFI_ADMIN_VERIFY_URL' : 'RAVIFI_ADMIN_ACCOUNT_ID'],
      message: 'RAVIFI_ADMIN_VERIFY_URL and RAVIFI_ADMIN_ACCOUNT_ID must be set together',
    });
  }

  const missing = VAPID_SETTINGS.filter((name) => env[name] === undefined);
  if (missing.length === VAPID_SETTINGS.length) return;
  for (const name of missing) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [name],
      message: 'the three RAVIFI_VAPID_ settings must be set together',
    });
  }
});

const VAPID_SETTINGS = [
  'RAVIFI_VAPID_PUBLIC_KEY',
  'RAVIFI_VAPID_PRIVATE_KEY',
  'RAVIFI_VAPID_SUBJECT',
] as const;

/** An empty string is an absent variable, not a value that should coerce to `0` or `''`. */
function present(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string' && value.trim() !== '') out[key] = value;
  }
  return out;
}

/** Trailing slashes make mail links and origin comparison ambiguous; strip them once, here. */
function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

function absolute(path: string): string {
  return isAbsolute(path) ? path : resolve(process.cwd(), path);
}

/**
 * Parse and validate the process environment. Throws {@link ConfigError} listing every offending
 * variable at once, so an operator fixes one env file rather than restarting per mistake.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = checkedEnvSchema.safeParse(present(env));
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => {
      const name = issue.path.join('.') || '(root)';
      return `  ${name}: ${issue.message}`;
    });
    throw new ConfigError(`invalid Ravifi configuration:\n${lines.join('\n')}`);
  }
  const raw = parsed.data;
  const { RAVIFI_ADMIN_VERIFY_URL: verifyUrl, RAVIFI_ADMIN_ACCOUNT_ID: accountId } = raw;
  const {
    RAVIFI_VAPID_PUBLIC_KEY: publicKey,
    RAVIFI_VAPID_PRIVATE_KEY: privateKey,
    RAVIFI_VAPID_SUBJECT: subject,
  } = raw;
  return {
    env: raw.RAVIFI_ENV,
    host: raw.RAVIFI_HOST,
    port: raw.RAVIFI_PORT,
    publicOrigin: normalizeOrigin(raw.RAVIFI_PUBLIC_ORIGIN),
    dataDir: absolute(raw.RAVIFI_DATA_DIR),
    clientDist: absolute(raw.RAVIFI_CLIENT_DIST),
    smtpUrl: raw.RAVIFI_SMTP_URL,
    mailFrom: raw.RAVIFI_MAIL_FROM,
    supportEmail: raw.RAVIFI_SUPPORT_EMAIL,
    maxPhotoBytes: raw.RAVIFI_MAX_PHOTO_BYTES,
    maxImportBytes: raw.RAVIFI_MAX_IMPORT_BYTES,
    sessionTtlDays: raw.RAVIFI_SESSION_TTL_DAYS,
    logLevel: raw.RAVIFI_LOG_LEVEL,
    adminSignIn: verifyUrl && accountId ? { verifyUrl, accountId } : null,
    vapid: publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null,
  };
}

/**
 * A fully populated configuration for tests. `dataDir` is the one field a caller must override,
 * because every test file gets its own temporary directory (`architecture/13` § Layer 2).
 */
export function testConfig(overrides: Partial<Config> = {}): Config {
  const base: Config = {
    env: 'test',
    host: '127.0.0.1',
    port: 0,
    publicOrigin: 'http://127.0.0.1:8410',
    dataDir: resolve(process.cwd(), '.tmp/ravifi-test'),
    clientDist: resolve(process.cwd(), 'client/dist'),
    smtpUrl: 'memory:',
    mailFrom: 'Ravifi <ravifi@example.test>',
    supportEmail: 'support@example.test',
    maxPhotoBytes: 26_214_400,
    maxImportBytes: 536_870_912,
    sessionTtlDays: 30,
    logLevel: 'silent',
    adminSignIn: null,
    vapid: null,
  };
  return { ...base, ...overrides };
}
