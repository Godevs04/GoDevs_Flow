import type { Request } from 'express';
import { z } from 'zod';
import { stateCodeOf } from '@godevsflow/shared/billing';
import { db, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { isDuplicateKey } from '../../lib/http';
import { jsonValue } from '../../lib/json';
import { minor, optStr } from '../../lib/z';
import { customFromBody } from '../customization/custom-fields';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const phoneSchema = z.string().trim().regex(/^[+\d][\d\s-]{6,15}$/, 'Enter a valid phone number');
export const customerSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(120),
  phone: phoneSchema.optional().or(z.literal('').transform(() => undefined)),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('').transform(() => undefined)),
  gstin: z.string().trim().toUpperCase().regex(GSTIN, 'GSTIN format is invalid').optional().or(z.literal('').transform(() => undefined)),
  address: z.object({ line1: optStr(160), line2: optStr(160), city: optStr(80), state: optStr(80), postalCode: optStr(12) }).optional(),
  group: optStr(60),
  priceTier: z.enum(['retail', 'wholesale']).default('retail'),
  creditLimitMinor: minor.default(0),
  creditDays: z.number().int().min(0).max(365).default(0),
  measurements: z.record(z.string().trim().max(40), z.string().trim().max(40)).optional(),
  notes: optStr(1000),
});

export const stateOf = (c: { gstin?: string | null; address?: unknown }) => stateCodeOf(c.gstin ?? undefined) ?? stateCodeOf((c.address as { state?: string } | null | undefined)?.state) ?? null;

export function dupPhone(e: unknown): never {
  if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another customer has this phone number', { fields: { phone: 'Already registered' } });
  throw e;
}

/** Adds a customer, for the apps and for the public API alike. */
export async function createCustomer(req: Request, input: z.infer<typeof customerSchema>) {
  const custom = await customFromBody(req, 'customer');
  const { address, measurements, ...rest } = input;
  const c = await db().customer
    .create({ data: { ...rest, address: jsonValue(address), measurements: jsonValue(measurements), stateCode: stateOf(input), ...(custom && { custom: custom as Prisma.InputJsonValue }) } })
    .catch(dupPhone);
  await audit(req, { action: 'customer.created', entity: 'customer', entityId: c.id, summary: `Customer ${c.name} added` });
  return c;
}
