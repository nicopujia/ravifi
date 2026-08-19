import { cp, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const from = resolve(here, '../src/db/migrations');
const to = resolve(here, '../dist/db/migrations');
await mkdir(dirname(to), { recursive: true });
await cp(from, to, { recursive: true });
console.log('copied migrations ->', to);
