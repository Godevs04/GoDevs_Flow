// @vitest-environment jsdom
/** The plans on the homepage: what may be ordered, and what may be said, whatever the catalogue answers. */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Catalog } from '../src/home/pricing/catalog';
import { PRICES_APPROVED } from '../src/home/pricing/content';
import { PricingSection } from '../src/home/pricing/PricingSection';

beforeEach(() => { vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} }); });
afterEach(cleanup);
const plan = (code: string) => ({ code, name: code, description: null, priceMonthlyMinor: 99_900, priceAnnualMinor: 999_000, setupFeeMinor: 0, trialDays: 14, usersLimit: 3, branchesLimit: 1, warehousesLimit: 1, includedModules: [] });
const catalog = (...codes: string[]): Catalog => ({ defaultPlan: 'starter', plans: codes.map(plan), modules: [] });
const show = (props: { catalog?: Catalog; loading?: boolean; failed?: boolean; showPrices?: boolean }) =>
  render(<MemoryRouter><PricingSection loading={false} failed={false} {...props} /></MemoryRouter>);
const registrations = () => [...new Set(screen.queryAllByRole('link').map((a) => a.getAttribute('href')!).filter((h) => h.startsWith('/register')))].sort();

describe('the plans on the homepage', () => {
  it('lead to registration only when they are on sale, and never for Enterprise', () => {
    show({ catalog: catalog('starter', 'growth', 'enterprise') });
    expect(registrations()).toEqual(['/register?plan=growth', '/register?plan=starter']);
    for (const a of screen.getAllByRole('link', { name: 'Contact sales' })) expect(a.getAttribute('href')).toBe('/contact?about=enterprise');
    cleanup();
    show({ catalog: catalog('growth') });
    expect(registrations()).toEqual(['/register?plan=growth']);
  });

  it.each([['nothing is published', { catalog: catalog() }], ['the server does not answer', { failed: true }], ['it is still loading', { loading: true }]])('offer no registration that would fail when %s', (_when, state) => {
    show(state);
    expect(registrations()).toEqual([]);
    expect(screen.getAllByRole('link', { name: 'Contact sales' }).length).toBeGreaterThan(0);
  });

  it('show the published prices and limits, and none where they are not approved', () => {
    expect(PRICES_APPROVED).toBe(true);
    const { container } = show({ catalog: catalog('starter', 'growth'), showPrices: false });
    expect(container.textContent).not.toMatch(/₹|\d+ (user|branch|stock location)/);
    cleanup();
    expect(show({ catalog: catalog('starter', 'growth') }).container.textContent).toContain('₹999');
    cleanup();
    // GST is named only when the server says that it is charged.
    expect(show({ catalog: { ...catalog('starter'), gstRate: 0 } }).container.textContent).toContain('No GST is added.');
    cleanup();
    expect(show({ catalog: { ...catalog('starter'), gstRate: 1800 } }).container.textContent).toContain('exclude GST');
    cleanup();
    // Nothing published: no amount is made up.
    expect(show({ catalog: catalog() }).container.textContent).not.toMatch(/₹/);
  });
});
