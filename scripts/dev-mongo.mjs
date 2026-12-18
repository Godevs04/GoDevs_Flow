#!/usr/bin/env node
/**
 * Starts a local single-node MongoDB replica set for development (transactions need a replica set).
 * Uses MONGOD_BIN, else `mongod` on PATH, else the mongodb-memory-server cache.
 * Data lives in ./.data/db (git-ignored).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { MongoClient } from 'mongodb';

const PORT = process.env.MONGO_PORT ?? '27027';
const dbPath = resolve('.data/db');
mkdirSync(dbPath, { recursive: true });

function findMongod() {
  if (process.env.MONGOD_BIN) return process.env.MONGOD_BIN;
  if (spawnSync('which', ['mongod']).status === 0) return 'mongod';
  const cache = join(homedir(), '.cache/mongodb-binaries');
  const hit = existsSync(cache) && readdirSync(cache).find((f) => f.startsWith('mongod-') && !f.endsWith('.md5'));
  if (hit) return join(cache, hit);
  console.error('mongod not found. Install MongoDB 7+ or set MONGOD_BIN.');
  process.exit(1);
}

const bin = findMongod();
console.log(`Starting ${bin} on 127.0.0.1:${PORT} (replSet rs0, data ${dbPath})`);
const child = spawn(bin, ['--replSet', 'rs0', '--port', PORT, '--bind_ip', '127.0.0.1', '--dbpath', dbPath, '--quiet'], { stdio: ['ignore', 'ignore', 'inherit'] });

// Initiate the replica set once the server accepts connections.
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 500));
  try {
    const c = new MongoClient(`mongodb://127.0.0.1:${PORT}/?directConnection=true`, { serverSelectionTimeoutMS: 1000 });
    await c.connect();
    const admin = c.db('admin');
    try {
      await admin.command({ replSetGetStatus: 1 });
    } catch {
      await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${PORT}` }] } });
      console.log('Replica set rs0 initiated');
    }
    await c.close();
    console.log(`MongoDB ready: mongodb://127.0.0.1:${PORT}/godevsflow?replicaSet=rs0`);
    break;
  } catch {
    /* not up yet */
  }
}

const stop = () => child.kill('SIGTERM');
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));
