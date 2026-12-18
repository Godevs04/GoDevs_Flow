import { z } from 'zod';
import { MAX_MINOR } from './list';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
export const minor = z.number().int('Amount must be in whole paise').min(0).max(MAX_MINOR);
export const signedMinor = z.number().int().min(-MAX_MINOR).max(MAX_MINOR);
export const qtyMilli = z.number().int('Quantity has too many decimals').positive('Quantity must be more than zero').max(1_000_000_000);
export const rate = z.number().int().min(0).max(10_000);
export const optStr = (max = 200) => z.string().trim().max(max).optional().transform((v) => (v === '' ? undefined : v));
export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Use YYYY-MM-DD');
export const PAY_METHOD = z.enum(['cash', 'upi', 'card', 'bank', 'credit_note', 'loyalty', 'other']);
