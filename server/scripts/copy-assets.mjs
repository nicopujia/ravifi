import { cp, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const here = dirname(fileURLToPath(import.meta.url));
const from = resolve(here, '../src/db/migrations');
const to = resolve(here, '../dist/db/migrations');
await mkdir(dirname(to), { recursive: true });
await cp(from, to, { recursive: true });
process.stdout.write(`copied migrations -> ${to}\n`);
