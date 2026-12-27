import { evaluate } from '@godevsflow/shared/permissions';
import type { Request } from 'express';
import { z } from 'zod';
import { db } from '../../db/client';
import { ctxFrom } from '../../lib/context';
import { AppError } from '../../lib/errors';
import { qtyMilli } from '../../lib/z';

export const returnLine = z.object({ index: z.number().int().min(0), qtyMilli, /** What the inspection found; left out, `restock` decides. */ condition: z.enum(['saleable', 'damaged', 'quarantine']).optional() });

/** The shop's own rules for taking goods back. Somebody with the right to approve may go beyond them; that is written to the log. */
export async function assertPolicy(req: Request, id: string, input: { lines: { condition?: string }[]; refundMethod?: string }): Promise<string | null> {
  const { settings } = await ctxFrom(req);
  const rule = settings.trade.returns;
  if (rule.inspect && input.lines.some((l) => !l.condition)) throw new AppError('VALIDATION_FAILED', 'Look at the goods first and say whether each is fit for sale, damaged or to be checked', { fields: { 'lines.0.condition': 'Required' } });
  const beyond: string[] = [];
  if (rule.days !== null) {
    const { date } = (await db().salesInvoice.findUnique({ where: { id }, select: { date: true } }))!;
    const last = new Date(date.getFullYear(), date.getMonth(), date.getDate() + rule.days + 1);
    if (new Date() >= last) beyond.push(`the ${rule.days} days for returns are over`);
  }
  if (input.refundMethod && input.refundMethod !== 'adjust_balance' && !(rule.methods as string[]).includes(input.refundMethod)) beyond.push(`money is not given back this way (${input.refundMethod.replace('_', ' ')})`);
  if (!beyond.length) return null;
  const why = beyond.join(', and ');
  if (!evaluate(req.auth!, 'pos.return.approve').allowed) throw new AppError('FORBIDDEN', `${why[0]!.toUpperCase()}${why.slice(1)}. Ask a manager who may approve it.`, { permission: 'pos.return.approve' });
  return why;
}
