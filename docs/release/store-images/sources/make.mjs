// Makes the store pictures from real app screens: node docs/release/store-images/sources/make.mjs [part of a file name]
// Needs Google Chrome. The texts are in SETS below. Every picture comes out at the exact size the store asks for.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const out = resolve(here, '..');
const { chromium } = createRequire(join(root, 'tests/e2e/x.js'))('@playwright/test');
const only = process.argv[2] ?? '';

const pnpm = join(root, 'node_modules/.pnpm');
const fira = join(pnpm, readdirSync(pnpm).find((d) => d.startsWith('@fontsource+fira-sans@')), 'node_modules/@fontsource/fira-sans/files');
const data = (file, type) => `data:${type};base64,${readFileSync(file).toString('base64')}`;
const fonts = [400, 500, 600, 700].map((w) => `@font-face{font-family:Fira;font-weight:${w};src:url(${data(join(fira, `fira-sans-latin-${w}-normal.woff2`), 'font/woff2')})}`).join('');
const icon = data(join(here, 'icon.png'), 'image/png');
const screen = (name) => data(join(here, 'screens', `${name}.png`), 'image/png');

const THEMES = {
  dark: { bg: 'radial-gradient(90% 60% at 80% 0%, #0f4a47 0%, #0a2f33 45%, #082327 100%)', ink: '#fff', soft: '#b9d6d0', line: '#16C784', glow: 'rgba(22,199,132,.28)' },
  light: { bg: 'radial-gradient(90% 60% at 15% 0%, #ffffff 0%, #eef8f3 50%, #d9f1e5 100%)', ink: '#082327', soft: '#41585e', line: '#00B86B', glow: 'rgba(0,184,107,.20)' },
  green: { bg: 'radial-gradient(90% 65% at 20% 0%, #0a8f59 0%, #007F4C 45%, #045238 100%)', ink: '#fff', soft: '#d3f5e5', line: '#65E6B0', glow: 'rgba(101,230,176,.30)' },
};

const SETS = {
  iphone: { size: [1206, 2622], dir: 'app-store/iphone-1206x2622', device: { w: 912, top: 580, r: 96, b: 16 }, head: 114, sub: 48, pad: 122, shots: [
    ['home', 'dark', 'Your business,<br>in your pocket', 'Today’s sales, bills and dues at a glance'],
    ['billing', 'light', 'Bill in a<br>few taps', 'Search an item or scan its barcode'],
    ['checkout', 'green', 'GST worked out<br>for you', 'Record cash, UPI, card or bank payments'],
    ['invoice', 'light', 'Invoices ready<br>to share', 'Send a PDF or print it on the spot'],
    ['low-stock', 'dark', 'Know what is<br>running low', 'See low stock and your latest bills'],
    ['approvals', 'light', 'Approve from<br>anywhere', 'Leave and other requests, in one list'],
    ['work', 'green', 'Everything has<br>its place', 'Sell, stock, buy, money and people'],
  ] },
  ipad: { size: [2064, 2752], dir: 'app-store/ipad-2064x2752', device: { w: 1560, top: 540, r: 56, b: 24 }, head: 150, sub: 64, pad: 130, shots: [
    ['home', 'dark', 'Your business at a glance', 'Today’s sales, bills, dues and best sellers'],
    ['billing', 'light', 'Bill in a few taps', 'Search an item or scan its barcode'],
    ['checkout', 'green', 'GST worked out for you', 'Record cash, UPI, card or bank payments'],
    ['invoice', 'light', 'Invoices ready to share', 'Send a PDF or print it on the spot'],
    ['work', 'dark', 'Everything has its place', 'Sell, stock, buy, money and people'],
  ] },
};

// Apple crops these to fit each place, so what matters stays inside the safe area [x, y, width, height] it gives for each:
// https://developer.apple.com/help/app-store-connect/reference/app-information/creative-assets-specifications
const WIDE = [
  { file: 'app-store/header/header-3840x1646.png', size: [3840, 1646], safe: [1097, 493, 1646, 661], phones: [['checkout', 40, 500], ['billing', 560, 250]], w: 464 },
  { file: 'app-store/header-and-search/universal-5244x2950.png', size: [5244, 2950], safe: [1921, 660, 1402, 962], phones: [['checkout', 90, 900], ['billing', 1010, 480]], w: 830 },
  { file: 'app-store/search-result/search-3840x2560.png', size: [3840, 2560], safe: [836, 765, 2168, 1030], phones: [['billing', 60, 520]], w: 690 },
  { file: 'app-store/search-result/search-1920x1280.png', size: [1920, 1280], safe: [418, 383, 1084, 515], phones: [['billing', 30, 260]], w: 345 },
];
const RIGHT = { billing: 'invoice', checkout: 'home' };

/** One long curve; each picture of a set shows its own stretch, so they join up side by side. */
const curve = (w, h, i, n, color, drop = 0) => {
  const y = (x) => h * (0.6 + drop + 0.17 * Math.sin((x / w) * 1.9 + 0.6));
  const points = Array.from({ length: (n + 1) * 24 + 1 }, (_, k) => k - 12).map((k) => [(k * w) / 24, y((k * w) / 24)]);
  const d = `M${points.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}`;
  return `<svg width="${w}" height="${h}" viewBox="${i * w} 0 ${w} ${h}" style="position:absolute;inset:0"><path d="${d}" fill="none" stroke="${color}" stroke-opacity=".16" stroke-width="${h * 0.13}"/><path d="${d}" fill="none" stroke="${color}" stroke-opacity=".5" stroke-width="${h * 0.006}" transform="translate(0 ${-h * 0.09})"/></svg>`;
};
const frame = (src, { w, r, b }, style = '') =>
  `<div style="position:absolute;box-sizing:content-box;width:${w}px;padding:${b}px;background:#0b1518;border-radius:${r}px;box-shadow:0 0 0 ${Math.max(1, b / 6)}px #47585c,0 ${w * 0.05}px ${w * 0.12}px rgba(3,20,22,.42);${style}"><img src="${src}" style="display:block;width:100%;border-radius:${r - b}px"></div>`;
const page = (w, h, t, body) =>
  `<!doctype html><meta charset="utf-8"><style>${fonts}*{margin:0;box-sizing:border-box}body{width:${w}px;height:${h}px;overflow:hidden;position:relative;background:${t.bg};color:${t.ink};font-family:Fira}</style>${body}`;

function shot(set, i) {
  const [w, h] = set.size;
  const [name, theme, title, sub] = set.shots[i];
  const t = THEMES[theme];
  const d = set.device;
  return page(w, h, t, `${curve(w, h, i, set.shots.length, t.line)}
    <div style="position:absolute;top:${set.pad}px;width:100%;text-align:center;padding:0 ${w * 0.05}px">
      <div style="font-weight:700;font-size:${set.head}px;line-height:1.06;letter-spacing:-.022em">${title}</div>
      <div style="font-size:${set.sub}px;line-height:1.3;color:${t.soft};margin-top:${set.head * 0.3}px">${sub}</div></div>
    ${frame(screen(`${set.key}/${name}`), d, `top:${d.top}px;left:${(w - d.w) / 2 - d.b}px`)}`);
}

/** Apple's wide pictures: name and promise in the safe area, phones at the sides, where a crop does no harm. */
function wide({ size: [w, h], safe: [x, y, sw, sh], phones, w: p }) {
  const t = THEMES.dark;
  const u = Math.min(sw / 1500, sh / 661);
  const d = { w: p, r: p * 0.11, b: p * 0.02 };
  const side = phones.map(([n, px, py], i) =>
    frame(screen(`iphone/${n}`), d, `left:${px}px;top:${py}px;z-index:${i}`) + frame(screen(`iphone/${RIGHT[n]}`), d, `left:${w - px - p - d.b * 2}px;top:${py}px;z-index:${i}`)).join('');
  return page(w, h, t, `${curve(w, h, 0, 1, t.line, 0.13)}${side}
    <div style="position:absolute;z-index:9;left:${x}px;top:${y}px;width:${sw}px;height:${sh}px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:${36 * u}px">
      <div style="display:flex;align-items:center;gap:${26 * u}px"><img src="${icon}" style="width:${120 * u}px;border-radius:${27 * u}px"><span style="font-weight:600;font-size:${64 * u}px">GoDevsFlow</span></div>
      <div style="font-weight:700;font-size:${148 * u}px;line-height:1.05;letter-spacing:-.024em">Run your business<br>from your phone</div>
      <div style="font-size:${54 * u}px;line-height:1.3;color:${t.soft}">Billing, stock and approvals together</div></div>`);
}

/** Google Play's banner. The phone's own status bar is left out of the screens. */
function banner(w, h) {
  const t = THEMES.dark;
  const p = 186;
  const phone = (n, x, y, z) => `<div style="position:absolute;left:${x}px;top:${y}px;z-index:${z};width:${p + 8}px;height:396px;padding:4px;background:#0b1518;border-radius:22px;box-shadow:0 0 0 1px #47585c,0 12px 30px rgba(3,20,22,.45)"><div style="border-radius:18px;overflow:hidden;height:100%;background:#fff"><img src="${screen(`iphone/${n}`)}" style="display:block;width:100%;margin-top:${-p * 0.135}px"></div></div>`;
  return page(w, h, t, `${curve(w, h, 0, 1, t.line, 0.17)}
    <div style="position:absolute;left:52px;top:0;height:100%;width:440px;display:flex;flex-direction:column;justify-content:center;gap:18px">
      <div style="display:flex;align-items:center;gap:13px"><img src="${icon}" style="width:54px;border-radius:12px"><span style="font-weight:600;font-size:28px">GoDevsFlow</span></div>
      <div style="font-weight:700;font-size:51px;line-height:1.06;letter-spacing:-.022em">Run your business from your phone</div>
      <div style="font-size:22px;color:${t.soft}">Billing, stock and approvals together</div></div>
    ${phone('billing', 506, 128, 1)}${phone('invoice', 794, 128, 1)}${phone('home', 650, 60, 2)}`);
}

const jobs = [];
for (const [key, set] of Object.entries(SETS)) {
  set.key = key;
  set.shots = set.shots.filter(([n]) => existsSync(join(here, 'screens', key, `${n}.png`)));
  set.shots.forEach(([n], i) => jobs.push([`${set.dir}/${String(i + 1).padStart(2, '0')}-${n}.png`, ...set.size, () => shot(set, i)]));
}
for (const v of WIDE) jobs.push([v.file, ...v.size, () => wide(v)]);
jobs.push(['google-play/feature-graphic-1024x500.png', 1024, 500, () => banner(1024, 500)]);

const browser = await chromium.launch({ channel: 'chrome' });
for (const [file, w, h, html] of jobs.filter(([f]) => f.includes(only))) {
  const tab = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await tab.setContent(html(), { waitUntil: 'load' });
  await tab.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode())); });
  mkdirSync(dirname(join(out, file)), { recursive: true });
  await tab.screenshot({ path: join(out, file) });
  await tab.close();
  console.log(file);
}
await browser.close();
