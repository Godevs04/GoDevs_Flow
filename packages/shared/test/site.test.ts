import { expect, it } from 'vitest';
import { SITE_URL, SUPPORT_EMAIL } from '../src/site';

/** One wrong letter sends customers and their mail to a stranger. */
it('the public address and the support email are the official ones', () => {
  expect([SITE_URL, SUPPORT_EMAIL]).toEqual(['https://godevsflow.com', 'hi@godevsflow.com']);
});
