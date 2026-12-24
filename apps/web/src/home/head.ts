// By path, not by package name: vite.config.ts uses this file too, and Node cannot load the package's TypeScript there.
import { SITE_URL } from '../../../../packages/shared/src/site.ts';

/**
 * What search engines and link previews read about each public address. The build writes it into one HTML file per page
 * (vite.config.ts), because most of them run no JavaScript; `applyHead` keeps it right while a visitor moves around.
 *
 * A new public page needs an entry here, a route in main.tsx, a rewrite in vercel.json and a line in sitemap.xml.
 * test/site.test.tsx fails when one of them is missing.
 */
export interface PageInfo { title: string; description: string }

export const PAGES: Record<string, PageInfo> = {
  '/': { title: 'GoDevsFlow: billing, stock and accounts software', description: 'Business software for Indian shops and traders: GST billing, stock, purchases, accounts and staff records in one place. Start with a free trial, no card needed.' },
  '/about': { title: 'About GoDevsFlow, a product of TeamGoDevs', description: 'What GoDevsFlow is, whom it is for, how it treats your figures and your data, and what is still being prepared.' },
  '/faq': { title: 'Questions and answers · GoDevsFlow', description: 'Answers about the plans, the free trial, payment, cancelling, your data and support, before you start with GoDevsFlow.' },
  '/support': { title: 'Support · GoDevsFlow', description: 'How to get help with GoDevsFlow, what to tell us, and what to do when you cannot sign in.' },
  '/contact': { title: 'Contact · GoDevsFlow', description: 'Write to the GoDevsFlow team with a question, a problem or an Enterprise enquiry. You get a reference number at once.' },
  '/privacy': { title: 'Privacy policy · GoDevsFlow', description: 'Which data GoDevsFlow stores on the website, in the web app and in the phone app, why, who receives it and how to have it deleted.' },
  '/terms': { title: 'Terms and conditions · GoDevsFlow', description: 'The terms for using GoDevsFlow: accounts, subscription and renewal, cancelling, your data and liability.' },
  '/refunds': { title: 'Refunds and cancellation · GoDevsFlow', description: 'How to cancel a GoDevsFlow subscription, what happens to your records, and how changes of plan and refunds are handled.' },
  '/delete-account': { title: 'Delete your account · GoDevsFlow', description: 'Delete your GoDevsFlow login or close your business account on the web, and read what is erased and what is kept.' },
};

/** The pages without an own entry: the app, sign-in, the console. Written as app.html and 404.html. */
const PRIVATE: PageInfo = { title: 'GoDevsFlow', description: 'Billing, stock, accounts and people in one set of books, by TeamGoDevs.' };

export const SHARE_IMAGE = { path: '/brand/share-1200x630.png', width: 1200, height: 630, alt: 'GoDevsFlow. Run, Manage, Grow.' };

/** Only what is true today: no price, no rating, no address, no phone number. */
const STRUCTURED = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', '@id': `${SITE_URL}/#organization`, name: 'TeamGoDevs', url: SITE_URL, logo: `${SITE_URL}/brand/icon-512.png`, brand: { '@type': 'Brand', name: 'GoDevsFlow', slogan: 'Run. Manage. Grow.' }, contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', url: `${SITE_URL}/contact` } },
    { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, name: 'GoDevsFlow', url: SITE_URL, inLanguage: 'en-IN', publisher: { '@id': `${SITE_URL}/#organization` } },
    { '@type': 'SoftwareApplication', name: 'GoDevsFlow', url: SITE_URL, applicationCategory: 'BusinessApplication', operatingSystem: 'Web browser', description: PAGES['/']!.description, publisher: { '@id': `${SITE_URL}/#organization` } },
  ],
};

export interface HeadTag { tag: 'title' | 'meta' | 'link' | 'script'; attrs: Record<string, string>; text?: string }

const clean = (path: string) => path.replace(/\/+$/, '') || '/';
const meta = (key: 'name' | 'property', name: string, content: string): HeadTag => ({ tag: 'meta', attrs: { [key]: name, content } });

export function headTags(address: string): HeadTag[] {
  const path = clean(address);
  const page = PAGES[path];
  if (!page) {
    // The online store of a customer is a public page of that business: it names itself, and may be found.
    const shop = /^\/shop(\/|$)/.test(path);
    return [{ tag: 'title', attrs: {}, text: PRIVATE.title }, ...(shop ? [] : [meta('name', 'robots', 'noindex'), meta('name', 'description', PRIVATE.description)])];
  }
  const url = `${SITE_URL}${path}`;
  return [
    { tag: 'title', attrs: {}, text: page.title },
    meta('name', 'description', page.description),
    { tag: 'link', attrs: { rel: 'canonical', href: url } },
    meta('property', 'og:site_name', 'GoDevsFlow'),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:locale', 'en_IN'),
    meta('property', 'og:url', url),
    meta('property', 'og:title', page.title),
    meta('property', 'og:description', page.description),
    meta('property', 'og:image', `${SITE_URL}${SHARE_IMAGE.path}`),
    meta('property', 'og:image:width', String(SHARE_IMAGE.width)),
    meta('property', 'og:image:height', String(SHARE_IMAGE.height)),
    meta('property', 'og:image:alt', SHARE_IMAGE.alt),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', page.title),
    meta('name', 'twitter:description', page.description),
    meta('name', 'twitter:image', `${SITE_URL}${SHARE_IMAGE.path}`),
    ...(path === '/' ? [{ tag: 'script', attrs: { type: 'application/ld+json' }, text: JSON.stringify(STRUCTURED) } satisfies HeadTag] : []),
  ];
}

// ---- in the HTML files ----------------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Fills the two places that index.html keeps for it: the head, and a few plain lines for whoever runs no JavaScript. */
export function writePage(html: string, address: string): string {
  const page = PAGES[clean(address)];
  const head = headTags(address).map(({ tag, attrs, text }) => {
    const open = `<${tag}${Object.entries({ ...attrs, 'data-page': '' }).map(([k, v]) => ` ${k}${v && `="${esc(v)}"`}`).join('')}`;
    // Inside a script nothing is escaped, so a `<` must not appear there.
    return tag === 'meta' || tag === 'link' ? `${open} />` : `${open}>${tag === 'script' ? text!.replace(/</g, '\\u003c') : esc(text!)}</${tag}>`;
  }).join('\n    ');
  const plain = page
    ? `<h1>${esc(page.title)}</h1><p>${esc(page.description)}</p><p>This page needs JavaScript to show everything.</p><ul>${Object.entries(PAGES).map(([p, i]) => `<li><a href="${p}">${esc(i.title)}</a></li>`).join('')}</ul>`
    : '<p>GoDevsFlow needs JavaScript. Please switch it on in your browser.</p>';
  return html.replace('<!--page-head-->', () => head).replace('<!--page-text-->', () => `<noscript>${plain}</noscript>`);
}

// ---- while a visitor moves around ------------------------------------------------------------------------------

export function applyHead(address: string) {
  document.head.querySelectorAll('[data-page]').forEach((e) => e.remove());
  for (const { tag, attrs, text } of headTags(address)) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries({ ...attrs, 'data-page': '' })) el.setAttribute(k, v);
    if (text) el.textContent = text;
    document.head.append(el);
  }
}
