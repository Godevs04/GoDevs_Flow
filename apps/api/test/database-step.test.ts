/** A server that is newer than its database must notice it at the start, not at the first purchase. See src/db/expected.ts. */
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { missingInDb } from '../src/db/client';
import { missingIn, missingText } from '../src/db/expected';
import { DB_COLUMNS, DB_ENUMS, TENANT_MODELS } from '../src/db/schema-meta.generated';
import { testDb, useDatabase } from './helpers';

useDatabase();

async function change(...sql: string[]) {
  const c = new pg.Client({ connectionString: testDb.adminUrl() });
  await c.connect();
  try {
    for (const s of sql) await c.query(s);
  } finally {
    await c.end();
  }
}

describe('database step before the server', () => {
  it('finds nothing missing in a database made from this schema, with the restricted login', async () => {
    expect(await missingInDb()).toEqual([]);
    // The list itself is not empty or cut short.
    expect(Object.keys(DB_COLUMNS).length).toBeGreaterThan(TENANT_MODELS.size);
    expect(DB_COLUMNS.purchase_receipts).toEqual(expect.arrayContaining(['id', 'organizationId', 'taxUse', 'totalMinor']));
    expect(DB_ENUMS.PurchaseTaxUse).toEqual(['credit', 'cost']);
  });

  it('names a missing column, list value and table', async () => {
    await change('ALTER TABLE purchase_receipts DROP COLUMN "taxUse"');
    expect(await missingInDb()).toEqual(['purchase_receipts.taxUse']);
    await change(`ALTER TYPE "PurchaseTaxUse" RENAME VALUE 'cost' TO 'other'`, 'ALTER TABLE size_runs RENAME TO size_runs_old');
    expect((await missingInDb()).sort()).toEqual(['PurchaseTaxUse: cost', 'purchase_receipts.taxUse', 'size_runs']);
  });

  it('accepts a database that has more: an older program runs with a newer database', () => {
    const [needs, lists] = [{ a: ['x'] }, { l: ['one'] }];
    expect(missingIn({ columns: { a: ['x', 'y'], b: ['z'] }, enums: { l: ['one', 'two'], m: ['q'] } }, needs, lists)).toEqual([]);
    expect(missingIn({ columns: {}, enums: {} }, needs, lists)).toEqual(['a', 'l']);
  });

  it('keeps the line for the log short', () => {
    expect(missingText(['a.b'])).toBe('The database lacks 1 thing(s) this version needs: a.b. Run the migrations first (scripts/hosted-db.mjs migrate)');
    expect(missingText(Array.from({ length: 300 }, (_, i) => `t${i}`))).toMatch(/lacks 300 .* t9, …\. Run/);
  });
});
