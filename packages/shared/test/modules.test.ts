import { describe, expect, it } from 'vitest';
import { activeDependants, assertCatalogIntegrity, missingDependencies, requiredChain, MODULE_CATALOG } from '../src/modules';
import { PERMISSION_RESOURCES } from '../src/permissions';

describe('module catalogue', () => {
  it('has no cycles or unknown dependencies', () => expect(() => assertCatalogIntegrity()).not.toThrow());
  it('resolves transitive dependencies in order', () => {
    expect(requiredChain('restaurant')).toEqual(['catalog', 'inventory', 'crm', 'accounting', 'pos']);
  });
  it('reports missing dependencies', () => {
    expect(missingDependencies('pos', ['catalog'])).toEqual(['inventory', 'crm', 'accounting']);
  });
  it('finds active dependants', () => {
    expect(activeDependants('catalog', ['catalog', 'inventory', 'hrm'])).toEqual(['inventory']);
  });
  it('detects cycles', () => {
    const bad = [
      { ...MODULE_CATALOG[0]!, id: 'a', dependencies: ['b'] },
      { ...MODULE_CATALOG[0]!, id: 'b', dependencies: ['a'] },
    ];
    expect(() => assertCatalogIntegrity(bad)).toThrow(/cycle/);
  });
  it('every permission module exists in the catalogue', () => {
    const ids = new Set(MODULE_CATALOG.map((m) => m.id));
    for (const m of Object.keys(PERMISSION_RESOURCES)) expect(ids.has(m), m).toBe(true);
  });
});
