/**
 * Erases businesses whose owner asked to close them and whose grace period is over.
 *
 *   pnpm --filter @godevsflow/api accounts:purge                    list the requests; changes nothing
 *   pnpm --filter @godevsflow/api accounts:purge --confirm DEL-…    erase that one business, for good
 *
 * Needs DATABASE_MIGRATE_URL (the schema owner) and the same DOCUMENT_STORAGE settings as the API.
 */
import pg from 'pg';
import { listClosures, purgeOrganization } from '../modules/core/purge.service';
import { storage } from '../modules/documents/storage';

const url = process.env.DATABASE_MIGRATE_URL;
if (!url) throw new Error('DATABASE_MIGRATE_URL is not set');
const i = process.argv.indexOf('--confirm');
const reference = i > 0 ? process.argv[i + 1] : undefined;
if (i > 0 && !reference) throw new Error('--confirm needs a reference');

const c = new pg.Client({ connectionString: url });
await c.connect();
try {
  if (reference) {
    const r = await purgeOrganization(c, reference, storage());
    console.log(`${reference}: erased ${r.rows} records and ${r.files} files`);
  } else {
    const all = await listClosures(c);
    if (!all.length) console.log('No business closures are waiting.');
    for (const r of all) console.log(`${r.reference}  ${r.due ? 'READY' : 'waiting'}  due ${r.dueAt.toISOString().slice(0, 10)}  ${r.name}`);
  }
} finally {
  await c.end();
}
