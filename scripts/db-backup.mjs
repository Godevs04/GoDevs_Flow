#!/usr/bin/env node
/**
 * Logical backup and restore with the MongoDB driver, for hosts without the database tools.
 * Production should prefer managed point-in-time backups or `mongodump --oplog` (docs/10-deployment.md);
 * this tool is the portable fallback and the one the restore drill uses.
 *
 *   node scripts/db-backup.mjs backup  <mongodb-uri> <out-dir>
 *   node scripts/db-backup.mjs restore <archive-dir> <mongodb-uri> [--drop]
 *   node scripts/db-backup.mjs verify  <archive-dir> <mongodb-uri>
 *
 * The archive is one gzipped Extended JSON (canonical) file per collection, so ObjectId, Date and
 * Decimal128 values survive exactly, plus manifest.json with document counts, SHA-256 checksums and
 * the index definitions. Restore refuses a non-local URI unless GDF_ALLOW_REMOTE_RESTORE=yes, and
 * refuses to write into a database that already has data unless --drop is given.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { createGunzip, createGzip } from 'node:zlib';
import mongodb from 'mongodb';

const { MongoClient } = mongodb;
const EJSON = mongodb.BSON.EJSON;

const [cmd, a, b, flag] = process.argv.slice(2);
const usage = () => { console.error('usage: db-backup.mjs backup <uri> <out-dir> | restore <dir> <uri> [--drop] | verify <dir> <uri>'); process.exit(2); };
if (!['backup', 'restore', 'verify'].includes(cmd ?? '') || !a || !b) usage();

const dbName = (uri) => new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).pathname.replace(/^\//, '') || 'test';
const host = (uri) => new URL(uri.replace(/^mongodb(\+srv)?:/, 'http:')).hostname;
const local = (uri) => ['127.0.0.1', 'localhost', '::1'].includes(host(uri));

/** Order-independent digest of a collection: sorted per-document hashes. */
async function digest(coll) {
  const hashes = [];
  for await (const doc of coll.find({}, { sort: { _id: 1 } })) hashes.push(createHash('sha256').update(EJSON.stringify(doc, { relaxed: false })).digest('hex'));
  return { count: hashes.length, sha256: createHash('sha256').update(hashes.sort().join('')).digest('hex') };
}

async function backup(uri, out) {
  const client = await MongoClient.connect(uri);
  const db = client.db(dbName(uri));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = join(out, `${db.databaseName}-${stamp}`);
  mkdirSync(dir, { recursive: true });
  const manifest = { database: db.databaseName, createdAt: new Date().toISOString(), format: 'ejson-canonical-gzip/1', collections: {} };
  // A snapshot read keeps every collection at one point in time on a replica set.
  const session = client.startSession({ snapshot: true });
  try {
    for (const { name } of await db.listCollections({ type: 'collection' }, { nameOnly: true }).toArray()) {
      if (name.startsWith('system.')) continue;
      const coll = db.collection(name);
      const file = `${name}.ejson.gz`;
      const hashes = [];
      async function* lines() {
        for await (const doc of coll.find({}, { session, sort: { _id: 1 } })) {
          const line = EJSON.stringify(doc, { relaxed: false });
          hashes.push(createHash('sha256').update(line).digest('hex'));
          yield `${line}\n`;
        }
      }
      await pipeline(Readable.from(lines()), createGzip(), createWriteStream(join(dir, file)));
      const indexes = (await coll.indexes()).filter((i) => i.name !== '_id_');
      manifest.collections[name] = { file, count: hashes.length, sha256: createHash('sha256').update(hashes.sort().join('')).digest('hex'), indexes };
      console.log(`  ${name.padEnd(28)} ${String(hashes.length).padStart(7)} docs`);
    }
  } finally {
    await session.endSession();
    await client.close();
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`✓ backup written to ${dir}`);
  return dir;
}

async function restore(dir, uri, drop) {
  if (!local(uri) && process.env.GDF_ALLOW_REMOTE_RESTORE !== 'yes') throw new Error(`Refusing to restore into non-local ${host(uri)}; set GDF_ALLOW_REMOTE_RESTORE=yes after double-checking the target`);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const client = await MongoClient.connect(uri);
  const db = client.db(dbName(uri));
  try {
    const existing = (await db.listCollections({}, { nameOnly: true }).toArray()).filter((c) => !c.name.startsWith('system.'));
    if (existing.length && !drop) throw new Error(`${db.databaseName} already has ${existing.length} collection(s); pass --drop to replace it`);
    if (drop) await db.dropDatabase();
    for (const [name, meta] of Object.entries(manifest.collections)) {
      const coll = db.collection(name);
      let batch = [];
      let n = 0;
      const rl = createInterface({ input: createReadStream(join(dir, meta.file)).pipe(createGunzip()), crlfDelay: Infinity });
      for await (const line of rl) {
        if (!line) continue;
        batch.push(EJSON.parse(line, { relaxed: false }));
        if (batch.length === 1000) { await coll.insertMany(batch, { ordered: true }); n += batch.length; batch = []; }
      }
      if (batch.length) { await coll.insertMany(batch, { ordered: true }); n += batch.length; }
      if (!n) await db.createCollection(name).catch(() => {});
      for (const ix of meta.indexes ?? []) {
        const { key, name: ixName, v: _v, ns: _ns, ...options } = ix;
        await coll.createIndex(key, { name: ixName, ...options });
      }
      console.log(`  ${name.padEnd(28)} ${String(n).padStart(7)} docs, ${(meta.indexes ?? []).length} indexes`);
    }
  } finally {
    await client.close();
  }
  console.log(`✓ restored into ${dbName(uri)}`);
}

async function verify(dir, uri) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const client = await MongoClient.connect(uri);
  const db = client.db(dbName(uri));
  let bad = 0;
  try {
    for (const [name, meta] of Object.entries(manifest.collections)) {
      const d = await digest(db.collection(name));
      const ok = d.count === meta.count && d.sha256 === meta.sha256;
      if (!ok) bad++;
      console.log(`  ${ok ? '✓' : '✗'} ${name.padEnd(28)} ${d.count}/${meta.count}`);
    }
  } finally {
    await client.close();
  }
  if (bad) { console.error(`✗ ${bad} collection(s) differ from the backup`); process.exit(1); }
  console.log('✓ every collection matches the backup (count and content checksum)');
}

if (cmd === 'backup') await backup(a, b);
else if (cmd === 'restore') await restore(a, b, flag === '--drop');
else await verify(a, b);
