import { assertCatalogIntegrity, MODULE_CATALOG } from '@godevsflow/shared/modules';
import { db } from '../../db/client';

/**
 * Syncs the code-side module catalogue into module_definitions. Lifecycle and pricing are owned by the
 * platform admin and preserved, except that unimplemented modules are forced back to draft so they can
 * never be sold.
 */
export async function syncModuleCatalog() {
  assertCatalogIntegrity();
  for (const m of MODULE_CATALOG) {
    const fields = { name: m.name, description: m.description, category: m.category, version: m.version, dependencies: [...m.dependencies], industries: [...m.industries], implemented: m.implemented };
    await db().moduleDefinition.upsert({
      where: { moduleId: m.id },
      update: fields,
      create: { moduleId: m.id, ...fields, lifecycle: m.alwaysOn ? 'published' : 'draft', priceMonthlyMinor: 0, priceAnnualMinor: 0 },
    });
  }
  await db().moduleDefinition.updateMany({ where: { implemented: false, lifecycle: 'published' }, data: { lifecycle: 'draft' } });
}
