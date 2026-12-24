/** For the website, without a session: how support can be reached, and enquiries from people who have no account. */
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { emailSchema } from '@godevsflow/shared/schemas';
import { SUPPORT_LIMITS } from '@godevsflow/shared/support';
import { db } from '../../db/client';
import { parse } from '../../lib/http';
import { limiterHandler, limiterStore } from '../../middleware/security';
import { line, mailSupport, phoneNumber, publicSupport, supportSettings, text } from './support.service';

export const publicSupportRouter = Router();

publicSupportRouter.get('/public/support', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=60').json(publicSupport(await supportSettings()));
});

export const ENQUIRIES_PER_HOUR = 10;
/** Its own small allowance for each address. The same in tests, where it is tested. */
export const enquiryLimiter = rateLimit({
  store: limiterStore('enquiry'), passOnStoreError: true, windowMs: 3_600_000, limit: ENQUIRIES_PER_HOUR, standardHeaders: 'draft-8', legacyHeaders: false, handler: limiterHandler,
});

const optional = <T extends z.ZodType>(schema: T) => z.literal('').transform(() => undefined).or(schema).optional();
const enquirySchema = z.object({
  kind: z.enum(['enterprise', 'general']),
  name: line(2, 100),
  business: optional(line(1, 120)),
  email: emailSchema,
  phone: optional(phoneNumber),
  message: text(5, SUPPORT_LIMITS.message),
  /** Hidden on the page. Only a program fills it in. */
  website: z.string().max(2000).optional(),
});

const newReference = () => `ENQ-${randomBytes(5).toString('hex').toUpperCase()}`;

publicSupportRouter.post('/public/enquiries', enquiryLimiter, async (req, res) => {
  const { website, ...input } = parse(enquirySchema, req.body);
  // A program gets the same answer as a person, so that it learns nothing.
  if (website) {
    res.status(201).json({ reference: newReference() });
    return;
  }
  // Sent twice in a row is one enquiry.
  const again = await db().supportEnquiry.findFirst({ where: { email: input.email, kind: input.kind, message: input.message, createdAt: { gt: new Date(Date.now() - 600_000) } }, select: { reference: true } });
  if (again) {
    res.status(201).json(again);
    return;
  }
  const { reference, id, kind } = await db().supportEnquiry.create({ data: { ...input, reference: newReference() } });
  // Saved first: the mail is only a hint for the team and may fail.
  try {
    mailSupport(await supportSettings(), `New ${kind === 'enterprise' ? 'Enterprise ' : ''}enquiry ${reference}`, 'Somebody wrote through the website. Read it in the console.', `/platform-admin/helpdesk/enquiries?open=${id}`);
  } catch (err) {
    req.log.warn({ err }, 'enquiry saved, mail not queued');
  }
  res.status(201).json({ reference });
});
