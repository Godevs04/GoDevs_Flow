/**
 * API shapes of agriculture records: lines under `lines`, a reversal as `reversal: { at, by, reason }`.
 * Row types come from the client's own queries, so money columns are numbers (withMoney), not bigint.
 */
import { db, type Prisma } from '../../db/client';
import { child } from '../projects/views';
import { reversible } from '../construction/views';

const LINES = { lines: { orderBy: { lineNo: 'asc' } } } as const;

export const findInput = (where: Prisma.InputApplicationWhereInput) => db().inputApplication.findFirst({ where, include: LINES });
export const findHarvest = (where: Prisma.HarvestWhereInput) => db().harvest.findFirst({ where, include: LINES });
export const INPUT_INCLUDE = LINES;
export const HARVEST_INCLUDE = LINES;

export function inputOut(x: NonNullable<Awaited<ReturnType<typeof findInput>>>) {
  const { lines, ...head } = x;
  return { ...reversible(head), lines: lines.map((l) => child(l, 'applicationId')) };
}

export function harvestOut(x: NonNullable<Awaited<ReturnType<typeof findHarvest>>>) {
  const { lines, ...head } = x;
  return { ...reversible(head), lines: lines.map((l) => child(l, 'harvestId')) };
}
