// Weekly restore verification: restore the newest database copy into a scratch directory, assert
// the schema is present and that a sampled photo actually exists in the photo backup.
// A backup nobody has ever restored is a hope, not a backup.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const [dbPath, photoDir] = process.argv.slice(2);
const db = new Database(dbPath, { readonly: true });

const tables = db.prepare("SELECT count(*) AS c FROM sqlite_master WHERE type = 'table'").get();
const accounts = db.prepare('SELECT count(*) AS c FROM accounts').get();
const snapshots = db.prepare('SELECT count(*) AS c FROM snapshots').get();
const photo = db.prepare('SELECT id FROM photos LIMIT 1').get();

console.log(
  `restore check: tables=${tables.c} accounts=${accounts.c} snapshots=${snapshots.c} ` +
    `samplePhoto=${photo ? photo.id : 'none'}`,
);

if (tables.c < 8) {
  console.error(`restore verification FAILED: expected the full schema, saw ${tables.c} tables`);
  process.exit(1);
}
if (photo && photoDir) {
  const path = `${photoDir}/${photo.id.slice(0, 2)}/${photo.id}.jpg`;
  if (!existsSync(path)) {
    console.error(`restore verification FAILED: sampled photo missing from backup: ${path}`);
    process.exit(1);
  }
  console.log(`sample photo present in backup: ${path}`);
}
db.close();
