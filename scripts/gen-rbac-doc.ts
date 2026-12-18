/**
 * Regenerates docs/05-rbac-permission-matrix.md from the code that the API enforces.
 *   pnpm docs:rbac
 */
import { writeFileSync } from 'node:fs';
import { ACTIONS, PERMISSION_RESOURCES, SYSTEM_ROLES, hasGrant } from '../packages/shared/src/permissions/index';
import { getModule } from '../packages/shared/src/modules/index';

const roles = SYSTEM_ROLES;
const out: string[] = [
  '# RBAC and Permission Matrix',
  '',
  '_Generated from `packages/shared/src/permissions` by `pnpm docs:rbac`. Do not edit by hand._',
  '',
  'A permission is `module.resource.action`. A request is allowed only when **all** hold (evaluated in the API, `packages/shared/src/permissions/evaluate.ts`):',
  '',
  '1. the module is activated for the organisation and the subscription is in good standing (or grace);',
  '2. one of the user\'s roles grants the key, `module.*`, or `*` (Owner only);',
  '3. for branch-scoped records, the branch is in the user\'s branch access (or the user has all-branch access).',
  '',
  'Anti-escalation: a user can only grant, or assign roles containing, permissions they themselves hold; they cannot edit users who hold more than they do. The Owner role and the owner account are locked.',
  '',
  '## System roles',
  '',
  '| Role | Description | Grants |',
  '|---|---|---|',
  ...roles.map((r) => `| ${r.name}${r.locked ? ' 🔒' : ''} | ${r.description} | ${r.permissions.length} |`),
  '',
  '## Matrix',
  '',
  'Columns are system roles; a cell lists the actions that role holds on the resource.',
  '',
];
const short = roles.map((r) => r.name.replace('Organisation ', 'Org ').replace(' Manager', ' Mgr'));
for (const [mod, resources] of Object.entries(PERMISSION_RESOURCES)) {
  out.push(`### ${getModule(mod)?.name ?? mod} (\`${mod}\`)`, '', `| Resource | ${short.join(' | ')} |`, `|---|${short.map(() => '---').join('|')}|`);
  for (const res of resources) {
    const cells = roles.map((r) => {
      const held = res.actions.filter((a) => hasGrant(r.permissions, `${mod}.${res.key}.${a}`));
      return held.length === res.actions.length ? 'all' : held.join(', ') || '—';
    });
    out.push(`| ${res.label}${res.sensitive ? ' ⚠︎' : ''} | ${cells.join(' | ')} |`);
  }
  out.push('');
}
out.push('⚠︎ sensitive resource (salaries, statements); highlighted in the role editor.', '', `Actions: ${ACTIONS.map((a) => `\`${a}\``).join(', ')}.`, '');
writeFileSync(new URL('../docs/05-rbac-permission-matrix.md', import.meta.url), out.join('\n'));
console.log('wrote docs/05-rbac-permission-matrix.md');
