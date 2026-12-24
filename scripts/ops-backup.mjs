#!/usr/bin/env node
/**
 * Encrypted backups kept away from the server, and the way back. Runs in the `ops` image (apps/api/Dockerfile), which has
 * pg_dump, pg_restore, age and rclone. Everything is set through the environment; there are no defaults for places or keys.
 *
 *   backup            dump, check, encrypt, copy to BACKUP_REMOTE, then delete copies older than BACKUP_KEEP_DAYS
 *   list              the copies in BACKUP_REMOTE
 *   restore <name>    fetch, decrypt, restore into the EMPTY database RESTORE_DATABASE_URL and compare every table
 *
 * backup:
 *   DATABASE_MIGRATE_URL   the schema owner's address (the app role would see no customer's rows)
 *   BACKUP_AGE_RECIPIENT   public key, "age1…" (made with `age-keygen`, NOT on the server: keep the secret key elsewhere)
 *   BACKUP_REMOTE          any rclone destination, e.g. "offsite:bucket/folder"; the remote itself comes from
 *                          RCLONE_CONFIG_OFFSITE_TYPE, RCLONE_CONFIG_OFFSITE_… (https://rclone.org/docs/#environment-variables)
 *   BACKUP_KEEP_DAYS       days to keep; 0 = never delete from here (the destination has its own rule)
 *   BACKUP_FILES_DIR       optional: the folder of uploaded files, when DOCUMENT_STORAGE=local
 *   BACKUP_PING_URL        optional: called after success, so that a monitor notices a backup that did not happen
 * restore:
 *   BACKUP_REMOTE, RESTORE_DATABASE_URL, BACKUP_AGE_IDENTITY_FILE (file with the secret key)
 *   RESTORE_FILES_DIR      required when the backup holds files: an empty folder to put them in
 *   GDF_ALLOW_REMOTE_RESTORE=yes when the database is on another host (see db-backup.mjs)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const NAME = /^godevsflow-\d{4}-\d{2}-\d{2}T[\dZ-]+\.tar\.age$/;
const FILES = 'files.tar';
const DB_TOOL = fileURLToPath(new URL('./db-backup.mjs', import.meta.url));

class OpsError extends Error {}
const need = (names) => {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) throw new OpsError(`Not set: ${missing.join(', ')}. See the top of scripts/ops-backup.mjs.`);
  return names.map((n) => process.env[n]);
};

function run(bin, args, { capture = false } = {}) {
  const r = spawnSync(bin, args, { stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'], encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new OpsError(`${bin}: ${r.error.message}`);
  if (r.status !== 0) throw new OpsError(`${bin} failed (exit ${r.status})`);
  return r.stdout ?? '';
}

/** Works in a private folder that is removed whatever happens: until it is encrypted, the dump is every customer's data. */
async function inWorkDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'gdf-ops-'));
  const clean = () => rmSync(dir, { recursive: true, force: true });
  for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { clean(); process.exit(1); });
  try {
    return await fn(dir);
  } finally {
    clean();
  }
}

const remotePath = (remote, name) => (/[:/]$/.test(remote) ? remote + name : `${remote}/${name}`);

async function backup() {
  const [, recipient, remote, keep] = need(['DATABASE_MIGRATE_URL', 'BACKUP_AGE_RECIPIENT', 'BACKUP_REMOTE', 'BACKUP_KEEP_DAYS']);
  if (!recipient.startsWith('age1')) throw new OpsError('BACKUP_AGE_RECIPIENT must be the public key (age1…), never the secret one');
  if (!/^\d+$/.test(keep)) throw new OpsError('BACKUP_KEEP_DAYS must be a whole number of days (0 = never delete)');
  const files = process.env.BACKUP_FILES_DIR;
  if (files && !existsSync(files)) throw new OpsError(`BACKUP_FILES_DIR: ${files} does not exist`);

  const name = `godevsflow-${new Date().toISOString().replace(/[:.]/g, '-')}.tar.age`;
  await inWorkDir((dir) => {
    const parts = join(dir, 'parts');
    mkdirSync(parts);
    run(process.execPath, [DB_TOOL, 'backup', 'env:DATABASE_MIGRATE_URL', parts]);
    const [dump] = readdirSync(parts);
    // The archive must at least be readable before an older one may go.
    run('pg_restore', ['--list', '--file=/dev/null', join(parts, dump, 'database.dump')]);
    // Files after the database: every file a row speaks of is then in the copy.
    // What is in the folder, not the folder itself: a restore would set rights on a folder that may belong to somebody else.
    const inside = files ? readdirSync(files) : [];
    if (inside.length) {
      writeFileSync(join(dir, 'names'), inside.map((n) => `./${n}\0`).join(''));
      run('tar', ['-cf', join(parts, FILES), '-C', files, '--null', '-T', join(dir, 'names')]);
    }
    run('tar', ['-cf', join(dir, 'backup.tar'), '-C', parts, '.']);
    run('age', ['--encrypt', '--recipient', recipient, '--output', join(dir, name), join(dir, 'backup.tar')]);
    run('rclone', ['copyto', join(dir, name), remotePath(remote, name)]);
    // Reads the copy back and compares it, so a cut-off upload is not taken for a backup.
    run('rclone', ['check', dir, remote, '--include', `/${name}`, '--one-way', '--download']);
  });
  // Only after a good new copy, and only files with our own name.
  if (Number(keep) > 0) run('rclone', ['delete', remote, '--max-depth', '1', '--include', '/godevsflow-*.tar.age', '--min-age', `${keep}d`]);
  if (process.env.BACKUP_PING_URL) {
    const r = await fetch(process.env.BACKUP_PING_URL, { signal: AbortSignal.timeout(15_000) }).catch((e) => ({ ok: false, status: e.message }));
    if (!r.ok) throw new OpsError(`The backup is safe, but BACKUP_PING_URL did not answer (${r.status})`);
  }
  console.log(`✓ ${name} encrypted, copied and compared`);
}

function list() {
  const [remote] = need(['BACKUP_REMOTE']);
  process.stdout.write(run('rclone', ['lsl', remote, '--max-depth', '1', '--include', '/godevsflow-*.tar.age'], { capture: true }) || 'No backups there.\n');
}

async function restore(name) {
  if (!name || !NAME.test(name)) throw new OpsError('Which one? Use a name from `list`.');
  const [remote, url, identity] = need(['BACKUP_REMOTE', 'RESTORE_DATABASE_URL', 'BACKUP_AGE_IDENTITY_FILE']);
  const role = process.env.DB_APP_ROLE ?? 'gdf_app';
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const { rowCount } = await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    if (!rowCount) throw new OpsError(`Create the role ${role} first (infrastructure/postgres/init-app-role.sh): the backup gives it its rights`);
  } finally {
    await c.end();
  }
  await inWorkDir((dir) => {
    run('rclone', ['copyto', remotePath(remote, name), join(dir, name)]);
    run('age', ['--decrypt', '--identity', identity, '--output', join(dir, 'backup.tar'), join(dir, name)]);
    const parts = join(dir, 'parts');
    mkdirSync(parts);
    run('tar', ['-xf', join(dir, 'backup.tar'), '-C', parts]);
    const dump = readdirSync(parts).find((x) => x !== FILES);
    const files = join(parts, FILES);
    const target = process.env.RESTORE_FILES_DIR;
    // Checked before the database is written, so that nothing is half done.
    if (existsSync(files)) {
      if (!target) throw new OpsError('This backup also holds uploaded files: set RESTORE_FILES_DIR to an empty folder');
      if (existsSync(target) && readdirSync(target).length) throw new OpsError(`RESTORE_FILES_DIR: ${target} is not empty`);
    }
    run(process.execPath, [DB_TOOL, 'restore', join(parts, dump), 'env:RESTORE_DATABASE_URL']);
    run(process.execPath, [DB_TOOL, 'verify', join(parts, dump), 'env:RESTORE_DATABASE_URL']);
    if (existsSync(files)) {
      mkdirSync(target, { recursive: true });
      run('tar', ['-xf', files, '-C', target]);
    }
  });
  console.log(`✓ ${name} restored and compared`);
}

const [cmd, arg] = process.argv.slice(2);
try {
  if (cmd === 'backup') await backup();
  else if (cmd === 'list') list();
  else if (cmd === 'restore') await restore(arg);
  else {
    console.log('usage: backup | list | restore <name>   (settings: see the top of scripts/ops-backup.mjs)');
    if (cmd !== 'help') process.exitCode = 2;
  }
} catch (e) {
  console.error(`✗ ${e instanceof OpsError ? e.message : (e.stack ?? e)}`);
  process.exitCode = 1;
}
