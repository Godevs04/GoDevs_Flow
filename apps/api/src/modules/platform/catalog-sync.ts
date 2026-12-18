import { assertCatalogIntegrity, MODULE_CATALOG } from '@godevsflow/shared/modules';
import { ModuleDefinition } from '../../models';

/**
 * Syncs the code-side module catalogue into `moduleDefinitions`. Lifecycle and pricing are
 * owned by the platform admin and preserved, except that unimplemented modules are forced
 * back to draft so they can never be sold.
 */
export async function syncModuleCatalog() {
  assertCatalogIntegrity();
  for (const m of MODULE_CATALOG) {
    await ModuleDefinition.updateOne(
      { moduleId: m.id },
      {
        $set: {
          name: m.name, description: m.description, category: m.category, version: m.version,
          dependencies: m.dependencies, industries: m.industries, implemented: m.implemented,
        },
        $setOnInsert: { lifecycle: m.alwaysOn ? 'published' : 'draft', priceMonthlyMinor: 0, priceAnnualMinor: 0 },
      },
      { upsert: true },
    );
  }
  await ModuleDefinition.updateMany({ implemented: false, lifecycle: 'published' }, { $set: { lifecycle: 'draft' } });
}
