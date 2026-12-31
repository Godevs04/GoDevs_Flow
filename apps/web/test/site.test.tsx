// @vitest-environment jsdom
/** The public pages: what they may say, what search engines are given, and the enquiry form. */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FC } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GUEST_PATHS } from '../src/app/guest-paths';
import { tenantRoutes } from '../src/app/routes';
import { AboutPage } from '../src/home/AboutPage';
import { ContactPage } from '../src/home/ContactPage';
import { DeleteAccountPage } from '../src/home/DeleteAccountPage';
import { FaqPage } from '../src/home/FaqPage';
import { applyHead, headTags, PAGES, writePage } from '../src/home/head';
import { LandingPage } from '../src/home/LandingPage';
import { PrivacyPage, RefundsPage, TermsPage } from '../src/home/legal';
import { openingHours } from '../src/home/support';
import { SupportPage } from '../src/home/SupportPage';
import { answered } from '../src/lib/wake';

// The stand-in server is awake; waking up has its own tests in wake.test.tsx.
answered();

const WEB = resolve(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(WEB, path), 'utf8');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const plan = (code: string, name: string) => ({ code, name, description: null, priceMonthlyMinor: 99_900, priceAnnualMinor: 999_000, setupFeeMinor: 0, trialDays: 14, usersLimit: 3, branchesLimit: 1, warehousesLimit: 1, includedModules: ['pos'] });
const mod = (moduleId: string, name: string) => ({ moduleId, name, description: `${name} for the shop`, category: 'operations', industries: ['*'], dependencies: [], priceMonthlyMinor: 100, priceAnnualMinor: 1000 });
/** A server that lists a plan the website has no words for. */
const catalog = { defaultPlan: 'growth', plans: [plan('starter', 'Starter'), plan('growth', 'Growth'), plan('professional', 'Professional'), plan('special-7', 'Contract Seven')], modules: [mod('pos', 'Counter'), mod('payroll', 'Payroll')] };
const support = { channels: ['email', 'ticket', 'chat', 'phone'], hours: [{ day: 1, from: '10:00', to: '18:00' }], timezone: 'Asia/Kolkata', email: 'hi@godevsflow.com', holidays: [] };

let wide = true;
let enquiry: (body: Record<string, unknown>) => Promise<Response> = async () => json({ reference: 'ENQ-1' }, 201);
beforeEach(() => {
  wide = true;
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/public/catalog')) return json(catalog);
    if (url.endsWith('/public/support')) return json(support);
    return enquiry(JSON.parse(String(init?.body)) as Record<string, unknown>);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const show = (Page: FC, at = '/') => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[at]}><Page /></MemoryRouter></QueryClientProvider>);

const SCREENS: Record<string, FC> = {
  '/': LandingPage, '/about': AboutPage, '/faq': FaqPage, '/support': SupportPage, '/contact': ContactPage,
  '/privacy': PrivacyPage, '/terms': TermsPage, '/refunds': RefundsPage, '/delete-account': DeleteAccountPage,
};

describe('what the public pages say', () => {
  it.each(Object.keys(PAGES).flatMap((p) => [[p, 'computer'], [p, 'phone']]))('%s on a %s names no unknown plan, bank transfer or other domain, and prices only with the plans', async (path, device) => {
    wide = device === 'computer';
    const { container } = show(SCREENS[path]!, path);
    if (path === '/') await screen.findByText('Counter', { selector: 'button span' });
    if (path === '/support') await screen.findByText('Phone call');
    // The bill in the picture at the top of the homepage has example figures.
    container.querySelector('[aria-label^="Illustration"]')?.remove();
    const links = [...container.querySelectorAll('a')].map((a) => a.href).join(' ');
    expect(`${container.textContent} ${links}`).not.toMatch(/contract seven|special-7|bank transfer|\bUTR\b|godexflow/i);
    if (path !== '/') expect(container.textContent).not.toContain('₹');
  });

  it('and the files behind them do not either, whatever the switches say', () => {
    const files = [...readdirSync(join(WEB, 'src/home'), { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/home/${f}`), 'index.html', 'public/robots.txt', 'public/sitemap.xml', 'public/site.webmanifest'];
    expect(files.length).toBeGreaterThan(20);
    for (const f of files) expect(read(f), f).not.toMatch(/bank transfer|\bUTR\b|godexflow|24\/7/i);
  });

  it('a module that no public plan includes stands only among the add-ons, with its price', async () => {
    show(LandingPage);
    await screen.findByText('Counter', { selector: 'button span' });
    expect(screen.queryByText('Payroll', { selector: 'button span' })).toBeNull();
    expect(screen.getByText('Payroll', { selector: 'li span' }).closest('li')!.textContent).toBe('Payroll₹1 / mo');
  });
});

describe('what search engines and hosts are given', () => {
  const vercel = JSON.parse(read('vercel.json')) as { redirects: { source: string; destination: string }[]; rewrites: { source: string; destination: string }[]; headers: { source: string; headers: { key: string; value: string }[] }[] };
  const served = (path: string) => vercel.rewrites.find(({ source }) => (source.endsWith('/:path*') ? `${path}/`.startsWith(source.slice(0, -6)) : source === path))?.destination;

  it('every page has a screen, a route, a file, a place in the sitemap, and a title and description of its own', () => {
    const paths = Object.keys(PAGES);
    expect(Object.keys(SCREENS).sort()).toEqual([...paths].sort());
    const main = read('src/main.tsx');
    for (const p of paths) {
      expect(main).toContain(`path: '${p}'`);
      if (p !== '/') expect(served(p)).toBe(`${p}.html`);
    }
    expect([...read('public/sitemap.xml').matchAll(/<loc>https:\/\/godevsflow\.com(.*?)<\/loc>/g)].map((m) => m[1])).toEqual(paths);
    for (const field of ['title', 'description'] as const) expect(new Set(Object.values(PAGES).map((p) => p[field])).size).toBe(paths.length);
    for (const { title, description } of Object.values(PAGES)) { expect(title.length).toBeLessThanOrEqual(60); expect(description.length).toBeLessThanOrEqual(165); }
  });

  it('every address of the app has a rewrite, so that only unknown ones answer "not found"', () => {
    const top = [...GUEST_PATHS, ...tenantRoutes.flatMap((r) => (r.path ? [r] : (r.children ?? []))).flatMap((r) => (r.path && r.path !== '*' ? [r.path.replace(/:\w+/g, 'x')] : []))];
    expect(top).toContain('/login');
    for (const p of [...top, '/platform-admin', '/app/sales']) expect(served(p), p).toMatch(/^\/(app|shop)\.html$/);
    expect(served('/nothing-here')).toBeUndefined();
    expect(served('/apple')).toBeUndefined();
  });

  it('addresses that people guess lead to the right place', () => {
    for (const { destination } of vercel.redirects) {
      const [path, hash] = destination.split('#');
      expect(Object.keys(PAGES)).toContain(path);
      if (hash) expect(read('src/home/pricing/PricingSection.tsx')).toContain(`id="${hash}"`);
    }
    expect(vercel.redirects.map((r) => r.source)).toEqual(['/pricing', '/questions']);
  });

  it('the browser refuses scripts from anywhere but us and the payment window', () => {
    const rule = vercel.headers.find((h) => h.source === '/(.*)')!.headers.find((h) => h.key === 'Content-Security-Policy')!.value;
    const scripts = rule.split('; ').find((x) => x.startsWith('script-src'));
    expect(scripts).toBe("script-src 'self' https://checkout.razorpay.com");
    expect(rule).toContain("frame-ancestors 'none'");
  });

  it('writes the head and a few plain lines into the HTML, and keeps the app out of search', () => {
    const about = writePage(read('index.html'), '/about');
    expect(about).toContain('<link rel="canonical" href="https://godevsflow.com/about"');
    expect(about).toContain('property="og:image" content="https://godevsflow.com/brand/share-1200x630.png"');
    expect(about).toContain('<noscript><h1>');
    expect(about).not.toMatch(/noindex|<!--page/);
    for (const p of ['/app', '/login', '/platform-admin/tenants', '/404', '/register']) expect(writePage(read('index.html'), p)).toContain('content="noindex"');
    expect(writePage(read('index.html'), '/shop/x')).not.toContain('noindex');
  });

  it('structured data has no price and no rating', () => {
    const data = headTags('/').find((t) => t.tag === 'script')!.text!;
    expect((JSON.parse(data) as { '@graph': { '@type': string }[] })['@graph'].map((x) => x['@type'])).toEqual(['Organization', 'WebSite', 'SoftwareApplication']);
    expect(data).not.toMatch(/"(offers|price|aggregateRating|review|telephone|address)"/);
  });

  it('replaces the head when the address changes', () => {
    applyHead('/about');
    applyHead('/terms');
    expect(document.title).toBe(PAGES['/terms']!.title);
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
    applyHead('/login');
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();
    expect(document.querySelector('meta[name="robots"]')!.getAttribute('content')).toBe('noindex');
  });
});

describe('the enquiry form', () => {
  const fill = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send enquiry' }));
  const typed = () => { fill('Your name', 'Asha'); fill('Email', 'asha@example.com'); fill('Your message', 'Do you have a boutique plan?'); };

  it('asks for what is missing before anything is sent', async () => {
    show(ContactPage, '/contact');
    send();
    await screen.findByText('Enter your name');
    expect(screen.getByText('Write your message')).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends the enquiry once and shows the reference', async () => {
    const bodies: unknown[] = [];
    enquiry = async (b) => { bodies.push(b); return json({ reference: 'ENQ-26-0007' }, 201); };
    show(ContactPage, '/contact?about=enterprise');
    typed();
    send();
    await screen.findByText('ENQ-26-0007');
    expect(bodies).toEqual([{ kind: 'enterprise', name: 'Asha', email: 'asha@example.com', message: 'Do you have a boutique plan?', website: '' }]);
    // The page moves the focus right after it has drawn the answer.
    await waitFor(() => expect(document.activeElement?.textContent).toBe('We have your enquiry'));
  });

  it.each([
    ['the server refuses a field', async () => json({ error: { code: 'VALIDATION_FAILED', message: 'Check the fields', details: { fields: { email: 'This address cannot be used' } } } }, 422), 'This address cannot be used'],
    ['there were too many enquiries', async () => json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' } }, 429), /was not sent. Too many attempts/],
    ['the connection is lost', async () => { throw new TypeError('offline'); }, /Your text is still here/],
    ['the server fails', async () => json({}, 500), /Your text is still here/],
  ] as const)('keeps what was typed when %s', async (_when, answer, message) => {
    enquiry = answer;
    show(ContactPage, '/contact');
    typed();
    send();
    await screen.findByText(message);
    expect((screen.getByLabelText('Your message') as HTMLTextAreaElement).value).toBe('Do you have a boutique plan?');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Send enquiry' }) as HTMLButtonElement).disabled).toBe(false));
  });
});

it('support hours: days in a row with the same times are one line', () => {
  const day = (d: number, from: string, to: string) => ({ day: d, from, to });
  expect(openingHours([day(7, '09:00', '12:00'), ...[1, 2, 3, 4].map((d) => day(d, '10:00', '18:30')), day(6, '10:00', '13:00'), day(6, '14:00', '17:00')])).toEqual([
    { days: 'Monday to Thursday', times: '10 am to 6:30 pm' },
    { days: 'Saturday', times: '10 am to 1 pm, 2 pm to 5 pm' },
    { days: 'Sunday', times: '9 am to 12 pm' },
  ]);
  expect(openingHours([])).toEqual([]);
});
