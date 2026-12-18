import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let rs: MongoMemoryReplSet;

export async function setup({ provide }: { provide: (k: string, v: string) => void }) {
  // Prefer an explicitly configured or cached binary so tests do not need network access.
  const cached = join(homedir(), '.cache/mongodb-binaries/mongod-arm64-darwin-8.3.16');
  const systemBinary = process.env.MONGOMS_SYSTEM_BINARY ?? (existsSync(cached) ? cached : undefined);
  rs = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    binary: systemBinary ? { systemBinary } : { version: '8.0.4' },
  });
  provide('mongoUri', rs.getUri());
}

export async function teardown() {
  await rs?.stop();
}
