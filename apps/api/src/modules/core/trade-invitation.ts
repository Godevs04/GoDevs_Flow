/**
 * An invitation lets one owner sign up in a trade that is still closed for everybody else. It is a signed text made by a super
 * admin: it names the trade, the day it ends, and the owner's email only as a keyed hash. Nothing is stored, and it opens
 * nothing but this one check: plan, price and rights are those of any other sign-up.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../../config';
import { AppError } from '../../lib/errors';

const key = createHmac('sha256', config.platformJwtSecret).update('godevsflow:trade-invitation:v1').digest();
const mac = (text: string) => createHmac('sha256', key).update(text).digest();
const mark = (email: string) => mac(`email:${email.trim().toLowerCase()}`).toString('base64url');

export function makeInvitation(industry: string, email: string, days: number, now = Date.now()) {
  const until = Math.floor(now / 1000) + days * 86_400;
  const body = Buffer.from(JSON.stringify([industry, until, mark(email)])).toString('base64url');
  return { invitation: `${body}.${mac(`invitation:${body}`).toString('base64url')}`, until: new Date(until * 1000) };
}

const refuse = (message: string, field: 'invitation' | 'owner.email' = 'invitation') => new AppError('VALIDATION_FAILED', message, { fields: { [field]: message } });

/** The trade it opens for this owner, or the reason why not. */
export function readInvitation(text: string, email: string, now = Date.now()): string {
  const [body = '', sig = ''] = text.split('.');
  const [got, want] = [Buffer.from(sig, 'base64url'), mac(`invitation:${body}`)];
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw refuse('This invitation is not complete. Open the link again as you received it.');
  const [industry, until, who] = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as [string, number, string];
  if (until * 1000 < now) throw refuse('This invitation has ended. Ask TeamGoDevs for a new one.');
  if (who !== mark(email)) throw refuse('This invitation is for another email address. Use the address it was sent to.', 'owner.email');
  return industry;
}
