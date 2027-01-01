import { z } from 'zod';
import { optStr } from '../../lib/z';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const supplierSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(120),
  phone: optStr(20),
  email: z.string().trim().email('Enter a valid email').optional().or(z.literal('').transform(() => undefined)),
  gstin: z.string().trim().toUpperCase().regex(GSTIN, 'GSTIN format is invalid').optional().or(z.literal('').transform(() => undefined)),
  address: z.object({ line1: optStr(160), city: optStr(80), state: optStr(80), postalCode: optStr(12) }).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).default(0),
  notes: optStr(1000),
});
