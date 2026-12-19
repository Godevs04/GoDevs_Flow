import { describe, expect, it } from 'vitest';
import '../src/config';

describe('business time zone', () => {
  it('computes calendar days in the business zone whatever the machine zone is', () => {
    // 19:30 UTC on 20 Dec is 01:00 on 21 Dec in India: a sale then belongs to the 21st.
    const t = new Date('2026-12-20T19:30:00Z');
    expect(process.env.TZ).toBe('Asia/Kolkata');
    expect(t.getDate()).toBe(21);
    expect(new Date(t.getFullYear(), t.getMonth(), t.getDate()).toISOString()).toBe('2026-12-20T18:30:00.000Z');
  });
});
