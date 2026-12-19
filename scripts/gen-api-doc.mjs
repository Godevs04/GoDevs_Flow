#!/usr/bin/env node
/**
 * Generates docs/19-api-endpoint-inventory.md from the Express route files, so the API inventory always matches
 * the code. Each row is one route: method, path (under /api/v1 unless noted) and the permission it requires.
 *
 *   node scripts/gen-api-doc.mjs
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const modulesDir = join(root, 'apps/api/src/modules');

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : /\.routes\.ts$/.test(f) ? [p] : [];
});

const ROUTE = /\b(\w+Router|router)\.(get|post|put|patch|delete)\(\s*'([^']+)'\s*,([^\n]*)/g;
const PERM = /require(?:Any)?Permissions?\(\s*(?:\[([^\]]*)\]|'([^']+)'|(\w+))/;

const groups = new Map();
let total = 0;
for (const file of walk(modulesDir).sort()) {
  const src = readFileSync(file, 'utf8');
  const module = relative(modulesDir, file).split('/')[0];
  for (const m of src.matchAll(ROUTE)) {
    const [, , method, path, rest] = m;
    const p = rest.match(PERM);
    let perm = '—';
    if (p) perm = p[1] ? p[1].replace(/'/g, '').split(',').map((x) => x.trim()).filter(Boolean).join(' or ') : p[2] ?? `(${p[3]})`;
    else if (/requirePlatform|platformAuth|requireOperator|superAdmin/i.test(rest)) perm = 'platform operator';
    else if (/public|storefront|webhook/i.test(path)) perm = 'public / signed';
    const list = groups.get(module) ?? [];
    list.push({ method: method.toUpperCase(), path, perm, file: relative(root, file) });
    groups.set(module, list);
    total++;
  }
}

const out = [
  '# API Endpoint Inventory (generated)',
  '',
  `Generated from the route files by \`node scripts/gen-api-doc.mjs\` — ${total} routes. Paths are mounted under`,
  '`/api/v1` (platform routes under `/api/v1/platform`). "Permission" is the RBAC check on the route; `—` means the',
  'route checks access inside the handler (for example "own records only") or is part of sign-in. Every tenant route',
  'is also scoped to the signed-in organisation by the tenancy plugin. `(NAME)` means any permission from the list',
  '`NAME` defined in that route file. Conventions are in',
  '[API Standards](03-api-standards-and-inventory.md).',
  '',
];
for (const [module, list] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  out.push(`## ${module}`, '', '| Method | Path | Permission |', '|---|---|---|');
  for (const r of list) out.push(`| ${r.method} | \`${r.path}\` | ${r.perm === '—' ? '—' : `\`${r.perm}\``} |`);
  out.push('');
}
writeFileSync(join(root, 'docs/19-api-endpoint-inventory.md'), out.join('\n'));
console.log(`docs/19-api-endpoint-inventory.md: ${total} routes in ${groups.size} modules`);
