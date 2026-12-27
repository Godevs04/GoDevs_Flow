import { Prisma, rawQuery } from '../../db/client';

/** SQL: `p` is a design whose stock is kept on its sizes and colours. */
export const isDesignSql = Prisma.sql`(p."variantGroupId" = p.id AND EXISTS (SELECT 1 FROM products s WHERE s."organizationId" = p."organizationId" AND s."variantGroupId" = p.id AND s.id <> p.id AND s.status = 'active'))`;

/**
 * Designs with sizes. A design that holds no stock itself is not "out of stock": its sizes are what is counted.
 * One that does hold stock (a shop that never split it) is listed like any other item.
 */
export async function designIds(organizationId: string): Promise<Set<string>> {
  const rows = await rawQuery<{ id: string }>(Prisma.sql`SELECT p.id FROM products p WHERE p."organizationId" = ${organizationId}::uuid AND ${isDesignSql}`);
  return new Set(rows.map((r) => r.id));
}
