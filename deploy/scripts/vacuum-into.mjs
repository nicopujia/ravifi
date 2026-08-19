// Consistent single-file copy of the live SQLite database.
// VACUUM INTO is safe to run against a live WAL writer, which is why the backup does not need
// to stop the service (.jri/specs/architecture/12-operations-and-deployment.md).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const [src, out] = process.argv.slice(2);
if (!src || !out) {
  console.error('usage: vacuum-into.mjs <source.db> <destination.db>');
  process.exit(1);
}
const db = new Database(src, { readonly: true });
db.prepare('VACUUM INTO ?').run(out);
db.close();
console.log(`vacuumed ${src} -> ${out}`);
