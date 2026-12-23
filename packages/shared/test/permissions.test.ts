import { describe, expect, it } from 'vitest';
import { evaluate, isOwner, isValidGrant, SYSTEM_ROLES } from '../src/permissions';

const subject = {
  grants: ['inventory.*', 'core.user.view'],
  activeModules: ['inventory', 'catalog'],
  branchAccess: { all: false, branchIds: ['b1'] },
};

describe('evaluate', () => {
  it('allows module wildcard grants for active modules', () => {
    expect(evaluate(subject, 'inventory.stock.view')).toEqual({ allowed: true });
  });
  it('denies when the module is inactive even with a grant', () => {
    expect(evaluate({ ...subject, activeModules: [] }, 'inventory.stock.view')).toMatchObject({ reason: 'MODULE_INACTIVE' });
  });
  it('treats core as always active', () => {
    expect(evaluate({ ...subject, activeModules: [] }, 'core.user.view').allowed).toBe(true);
  });
  it('denies missing permissions', () => {
    expect(evaluate(subject, 'core.user.create')).toMatchObject({ reason: 'MISSING_PERMISSION' });
  });
  it('enforces branch scope', () => {
    expect(evaluate(subject, 'inventory.stock.view', { branchId: 'b2' })).toMatchObject({ reason: 'BRANCH_DENIED' });
    expect(evaluate(subject, 'inventory.stock.view', { branchId: 'b1' }).allowed).toBe(true);
  });
  it('owner wildcard still respects module activation', () => {
    expect(evaluate({ ...subject, grants: ['*'] }, 'payroll.run.view')).toMatchObject({ reason: 'MODULE_INACTIVE' });
  });
  it('brings the everyday money screens with billing or purchasing, and nothing else of accounting', () => {
    const shop = { ...subject, grants: ['*'], activeModules: ['pos'] };
    for (const p of ['accounting.expense.create', 'accounting.summary.view']) {
      expect(evaluate(shop, p).allowed, p).toBe(true);
      expect(evaluate({ ...shop, activeModules: ['purchasing'] }, p).allowed, p).toBe(true);
      expect(evaluate({ ...shop, activeModules: ['core', 'crm'] }, p).allowed, p).toBe(false);
      expect(evaluate({ ...shop, grants: ['pos.*'] }, p).allowed, p).toBe(false);
    }
    for (const p of ['accounting.account.view', 'accounting.journal.view', 'accounting.report.view', 'accounting.bank.view']) expect(evaluate(shop, p).allowed, p).toBe(false);
  });
  it('knows the owner from everyone else, however much they were given', () => {
    expect(isOwner({ grants: ['*'] })).toBe(true);
    for (const r of SYSTEM_ROLES) expect(isOwner({ grants: r.permissions }), r.key).toBe(r.key === 'owner');
    for (const p of ['crm.receipt.void', 'purchasing.payment.void', 'purchasing.receipt.void']) expect(isValidGrant(p)).toBe(false);
  });
});

describe('catalogue', () => {
  it('validates grants', () => {
    expect(isValidGrant('core.user.view')).toBe(true);
    expect(isValidGrant('core.user.fly')).toBe(false);
    expect(isValidGrant('nope.*')).toBe(false);
  });
  it('system roles only reference known permissions', () => {
    for (const r of SYSTEM_ROLES) for (const p of r.permissions) expect(isValidGrant(p), `${r.key}: ${p}`).toBe(true);
  });
});
