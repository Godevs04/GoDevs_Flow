/** API shape of alterations: `customer: { name, phone }` and child rows under their old array names. */
import { db } from '../../db/client';
import type { Prisma } from '../../generated/prisma/client';
import { advanceOut, historyOut, refundOut } from '../services/views';

export const ALTERATION_INCLUDE = {
  items: { orderBy: { lineNo: 'asc' } },
  history: { orderBy: { at: 'asc' } },
  advances: { orderBy: { at: 'asc' } },
  advanceRefunds: { orderBy: { at: 'asc' } },
} as const satisfies Prisma.AlterationInclude;

const _fullAlteration = (id: string) => db().alteration.findFirst({ where: { id }, include: ALTERATION_INCLUDE });
export type AlterationRow = NonNullable<Awaited<ReturnType<typeof _fullAlteration>>>;

export function alterationOut(a: AlterationRow) {
  const { customerName, customerPhone, items, history, advances, advanceRefunds, ...rest } = a;
  return {
    ...rest,
    customer: { name: customerName ?? undefined, phone: customerPhone ?? undefined },
    items: items.map((i) => ({ garment: i.garment, work: i.work, measurements: (i.measurements as Record<string, string> | null) ?? undefined, chargeMinor: i.chargeMinor })),
    history: history.map(historyOut),
    advances: advances.map(advanceOut),
    advanceRefunds: advanceRefunds.map(refundOut),
  };
}
