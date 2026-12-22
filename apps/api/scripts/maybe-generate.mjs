#!/usr/bin/env node
// postinstall: generate the Prisma client and schema metadata when the schema is present. Container builds
// install dependencies before copying the sources, so the schema may not exist yet; the build generates then.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

if (!existsSync(new URL('../prisma/schema', import.meta.url))) process.exit(0);
const r = spawnSync('pnpm', ['db:generate'], { stdio: 'inherit', cwd: new URL('..', import.meta.url) });
process.exit(r.status ?? 1);
