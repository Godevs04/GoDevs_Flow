import { describe, expect, it } from 'vitest';
import { registerSchema, roleSchema } from '../src/schemas';

describe('schemas', () => {
  it('validates GSTIN format and normalises email', () => {
    const ok = registerSchema.safeParse({
      organization: { name: 'Kaveri Foods', industry: 'restaurant', gstin: '33aabcu9603r1zm' },
      owner: { name: 'Asha', email: ' Asha@Example.com ', password: 'kaveri-2026x' },
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.owner.email).toBe('asha@example.com');
      expect(ok.data.organization.gstin).toBe('33AABCU9603R1ZM');
    }
    const bad = registerSchema.safeParse({
      organization: { name: 'X Co', industry: 'retail', gstin: '1234' },
      owner: { name: 'Asha', email: 'a@b.co', password: 'short' },
    });
    expect(bad.success).toBe(false);
  });
  it('rejects full-access grants on custom roles', () => {
    expect(roleSchema.safeParse({ name: 'Sneaky', permissions: ['*'] }).success).toBe(false);
    expect(roleSchema.safeParse({ name: 'Stock', permissions: ['inventory.*'] }).success).toBe(true);
  });
});
