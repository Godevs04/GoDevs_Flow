import { MODULE_CATALOG, getModule, type ModuleDef } from './catalog';

/** Modules (transitively) required by `moduleId`, in activation order. Throws on cycles. */
export function requiredChain(moduleId: string, catalog: ModuleDef[] = MODULE_CATALOG): string[] {
  const map = new Map(catalog.map((m) => [m.id, m]));
  const order: string[] = [];
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (id: string) => {
    if (done.has(id)) return;
    if (visiting.has(id)) throw new Error(`Module dependency cycle at "${id}"`);
    const def = map.get(id);
    if (!def) throw new Error(`Unknown module "${id}"`);
    visiting.add(id);
    for (const dep of def.dependencies) visit(dep);
    visiting.delete(id);
    done.add(id);
    order.push(id);
  };
  visit(moduleId);
  return order.slice(0, -1);
}

/** Dependencies of `moduleId` that are not in `active`. */
export function missingDependencies(moduleId: string, active: readonly string[]): string[] {
  return requiredChain(moduleId).filter((d) => d !== 'core' && !active.includes(d));
}

/** Active modules that directly or transitively depend on `moduleId`. */
export function activeDependants(moduleId: string, active: readonly string[]): string[] {
  return active.filter((id) => id !== moduleId && getModule(id) && requiredChain(id).includes(moduleId));
}

/** Validates the whole catalogue at startup (unknown deps, cycles). */
export function assertCatalogIntegrity(catalog: ModuleDef[] = MODULE_CATALOG): void {
  const ids = new Set<string>();
  for (const m of catalog) {
    if (ids.has(m.id)) throw new Error(`Duplicate module id "${m.id}"`);
    ids.add(m.id);
  }
  for (const m of catalog) requiredChain(m.id, catalog);
}
