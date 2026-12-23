import { describe, expect, it } from 'vitest';
import * as shared from '../src/index';
import { INDUSTRY_EXPERIENCES, experienceFor, experienceModules, includedModulesFor, modulesToActivate, wordsFor } from '../src/index';
import { requiredChain } from '../src/modules/dependencies';

const roles = new Set((shared.SYSTEM_ROLES as readonly { key: string }[]).map((r) => r.key));

describe('industry experiences', () => {
  it.each(INDUSTRY_EXPERIENCES.map((e) => [e.key, e] as const))('%s names only roles that exist, and one experience per industry', (_, e) => {
    for (const r of e.roles) expect(roles, r).toContain(r);
    for (const i of e.industries) expect(experienceFor(i)).toBe(e);
    expect(new Set(e.categories).size).toBe(e.categories.length);
  });

  it.each(INDUSTRY_EXPERIENCES.map((e) => [e.key, e] as const))('%s switches modules on after what they need', (_, e) => {
    const order = modulesToActivate(e.planModules, e.industries[0]);
    order.forEach((m, at) => { for (const need of requiredChain(m)) if (need !== 'core') expect(order.slice(0, at), `${m} needs ${need}`).toContain(need); });
  });

  it('includes basic buying for all three trades whatever the plan', () => {
    for (const e of INDUSTRY_EXPERIENCES) expect(includedModulesFor([], e.industries[0])).toContain('purchasing');
  });

  it('switches on extra modules only when the plan has them', () => {
    expect(modulesToActivate([], 'supermarket')).not.toContain('hrm');
    expect(modulesToActivate(['hrm'], 'supermarket')).toContain('hrm');
  });

  it('gives every other business the plain product', () => {
    for (const i of ['hotel', '', null, undefined]) {
      expect(experienceFor(i)).toBeUndefined();
      expect(experienceModules(i)).toEqual([]);
      expect(modulesToActivate(['hrm'], i)).toEqual([]);
      expect(wordsFor(i).items).toBe('Products');
    }
  });
});
