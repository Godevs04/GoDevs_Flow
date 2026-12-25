#!/usr/bin/env node
/**
 * Decides which parts of the checks a change needs, for .github/workflows/ci.yml. Prints name=true|false per part.
 * When in doubt it says true: a file that no rule knows runs everything. `--test` checks the rules themselves.
 */
import { execFileSync } from 'node:child_process';

const PARTS = ['backend', 'web', 'mobile', 'image', 'browser'];
/** First match wins. Text files and pictures in docs/ are checked by nobody but the validation. */
const RULES = [
  [/^(docs\/|promo-videos\/|README\.md$|LICENSE|NOTICE|\.gitignore$)/, []],
  [/^apps\/web\//, ['web', 'browser']],
  [/^apps\/mobile\//, ['mobile']],
  [/^apps\/api\//, ['backend', 'image', 'browser']],
  [/^tests\/e2e\//, ['browser']],
  [/^(infrastructure\/|docker-compose|render\.yaml)/, ['image']],
  [/^(database|scripts)\//, ['backend', 'image', 'browser']],
];

export const partsFor = (files) => new Set(files.flatMap((f) => RULES.find(([re]) => re.test(f))?.[1] ?? PARTS));

if (process.argv.includes('--test')) {
  const cases = [
    [['docs/a.md', 'README.md'], ''], [['apps/web/src/a.tsx'], 'browser web'], [['apps/mobile/src/a.tsx'], 'mobile'],
    [['apps/api/src/a.ts'], 'backend browser image'], [['packages/shared/src/a.ts'], 'backend browser image mobile web'],
    [['pnpm-lock.yaml'], 'backend browser image mobile web'], [['.github/workflows/ci.yml'], 'backend browser image mobile web'], [['docs/a.md', 'apps/mobile/a'], 'mobile'],
  ];
  for (const [files, want] of cases) {
    const got = [...partsFor(files)].sort().join(' ');
    if (got !== want) { console.error(`${files}: expected "${want}", got "${got}"`); process.exit(1); }
  }
  console.warn(`ci-changes: ${cases.length} rules hold`);
} else {
  const all = process.env.EVERYTHING === 'true';
  const need = all ? new Set(PARTS) : partsFor(execFileSync('git', ['diff', '--name-only', 'HEAD^1', 'HEAD'], { encoding: 'utf8' }).split('\n').filter(Boolean));
  process.stdout.write(PARTS.map((p) => `${p}=${need.has(p)}\n`).join(''));
}
