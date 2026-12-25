// Makes every icon of the app and the stores from one drawing: node docs/release/store-images/sources/make-icons.mjs
// The shapes are in apps/mobile/assets/brand/mark.json. Needs Google Chrome.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const { chromium } = createRequire(join(root, 'tests/e2e/x.js'))('@playwright/test');
const M = JSON.parse(readFileSync(join(root, 'apps/mobile/assets/brand/mark.json'), 'utf8'));

/** The colours of the approved mark, for light surfaces. */
const FULL = { ring: ['#02B858', '#00784B', '#002A36'], win: ['#00604A', '#002F39'], arrow: ['#04C45A', '#00804C', '#004E46'], body: ['#00503F', '#00313B'], tail: ['#04C05A', '#00864D', '#005544'], swoosh: ['#7BF08D', '#06C956', '#04B954', '#52DF63'], fold: ['#00A54E', 0.75] };
const WHITE = { ring: ['#FFFFFF', '#FFFFFF', '#CFF5E2'], win: ['#B9F5D6', '#8FEBC0'], arrow: ['#FFFFFF', '#FFFFFF', '#E3FAEF'], body: ['#BFF0D8', '#E9FBF2'], tail: ['#FFFFFF', '#DDF8EA', '#A9E8CA'], swoosh: ['#D8FF8A', '#A6F56B', '#7CEB7A', '#C9FF8F'], fold: ['#4FD67A', 0.55] };
/** Also the colours of the opening, in apps/mobile/src/ui/opening.tsx. */
const NIGHT = { ring: ['#8CF5C6', '#1FCB86', '#0E9A68'], win: ['#D9FFF0', '#A8F3D2'], arrow: ['#FFFFFF', '#B6F8DA', '#3AD79A'], body: ['#0FA36C', '#0B7F59'], tail: ['#8CF5C6', '#23C887', '#0B7F59'], swoosh: ['#EFFFB0', '#8CF76E', '#35DD72', '#B8FF8A'], fold: ['#12B35F', 0.6] };
/** iOS colours this one itself. */
const GREY = { ring: ['#FFFFFF', '#F2F2F2', '#CFCFCF'], win: ['#E0E0E0', '#D0D0D0'], arrow: ['#FFFFFF', '#FFFFFF', '#E6E6E6'], body: ['#8E8E8E', '#A6A6A6'], tail: ['#F0F0F0', '#CFCFCF', '#A0A0A0'], swoosh: ['#D8D8D8', '#BDBDBD', '#B0B0B0', '#CFCFCF'], fold: ['#8A8A8A', 0.6] };
/** Android's one-colour icon: only the shape counts, so the parts need gaps and no shades. */
const FLAT = Object.fromEntries(Object.keys(GREY).map((k) => [k, k === 'fold' ? ['#FFFFFF', 0] : ['#FFFFFF', '#FFFFFF']]));

const LINES = { ring: [320, 137, 205, 345], win: [280, 222, 224, 283], arrow: [450, 100, 292, 262], body: [380, 290, 240, 390], tail: [440, 180, 366, 380], swoosh: [446, 160, 80, 370] };
const gradient = (id, cols, [x1, y1, x2, y2]) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${cols.map((c, i) => `<stop offset="${i / (cols.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const shape = (d, id) => `<path d="${d}" fill="url(#${id})"/>`;
/** The mark in the middle of a square of 1024, `w` wide. */
function mark(c, w, only) {
  const k = w / M.width;
  const parts = only ? '' : `${shape(M.ring, 'ring')}${shape(M.arrow, 'arrow')}${shape(M.body, 'body')}${shape(M.tail, 'tail')}${shape(M.swoosh, 'swoosh')}<path d="${M.fold}" fill="${c.fold[0]}" fill-opacity="${c.fold[1]}"/>`;
  return `<defs>${Object.entries(LINES).map(([n, l]) => gradient(n, c[n], l)).join('')}</defs><g transform="translate(${512 - M.centre[0] * k} ${512 - M.centre[1] * k}) scale(${k})">${M.windows.map((d) => shape(d, 'win')).join('')}${parts}</g>`;
}
const arcs = (colour, o) => [330, 440, 560, 690].map((r, i) => `<circle cx="1010" cy="60" r="${r}" fill="none" stroke="${colour}" stroke-opacity="${o * (1 - i * 0.2)}" stroke-width="2.5"/>`).join('');
const ground = (stops, glow, o, lines) => `<defs><linearGradient id="g" x1=".9" y1="0" x2=".12" y2="1">${stops.map(([at, c]) => `<stop offset="${at}" stop-color="${c}"/>`).join('')}</linearGradient><radialGradient id="l" cx=".82" cy=".13" r=".7"><stop offset="0" stop-color="${glow}" stop-opacity="${o}"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs><rect width="1024" height="1024" fill="url(#g)"/><rect width="1024" height="1024" fill="url(#l)"/>${lines}`;
const GREEN = ground([[0, '#19CF87'], [0.45, '#00915A'], [1, '#033B3A']], '#8DFFC9', 0.5, arcs('#fff', 0.2));
const DARK = ground([[0, '#0E4A48'], [0.5, '#082B30'], [1, '#04171B']], '#16C784', 0.45, arcs('#65E6B0', 0.2));
const PALE = ground([[0, '#FFFFFF'], [1, '#E4F6EC']], '#FFFFFF', 0, arcs('#00B86B', 0.14));

const APP = 'apps/mobile/assets/brand';
const STORE = 'docs/release/store-images';
/** [file, size, drawing, may be see-through] */
const FILES = [
  [`${APP}/icon-1024.png`, 1024, GREEN + mark(WHITE, 730)],
  [`${APP}/icon-dark-1024.png`, 1024, DARK + mark(NIGHT, 730)],
  [`${APP}/icon-tinted-1024.png`, 1024, `<rect width="1024" height="1024"/>${mark(GREY, 730)}`],
  // Android cuts its icon into a circle or another shape. Only the middle 626 are always seen.
  [`${APP}/adaptive-background.png`, 1024, GREEN],
  [`${APP}/adaptive-foreground.png`, 1024, mark(WHITE, 505), true],
  [`${APP}/adaptive-monochrome.png`, 1024, mark(FLAT, 505), true],
  // The first picture, before the app runs: only the window, where the opening then goes on.
  [`${APP}/opening-start.png`, 1024, mark(NIGHT, 1024, true), true],
  [`${STORE}/app-store/icon-1024.png`, 1024, GREEN + mark(WHITE, 730)],
  [`${STORE}/google-play/icon-512.png`, 512, GREEN + mark(WHITE, 730)],
  [`${STORE}/sources/icon.png`, 512, GREEN + mark(WHITE, 730)],
  [`${STORE}/icon-choices/green.png`, 1024, GREEN + mark(WHITE, 730)],
  [`${STORE}/icon-choices/dark.png`, 1024, DARK + mark(NIGHT, 730)],
  [`${STORE}/icon-choices/white.png`, 1024, PALE + mark(FULL, 730)],
];

const browser = await chromium.launch({ channel: 'chrome' });
for (const [file, size, drawing, clear] of FILES) {
  const tab = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await tab.setContent(`<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" style="display:block" width="${size}" height="${size}" viewBox="0 0 1024 1024">${drawing}</svg></body>`);
  mkdirSync(dirname(join(root, file)), { recursive: true });
  await tab.screenshot({ path: join(root, file), omitBackground: Boolean(clear) });
  await tab.close();
  console.log(file);
}
await browser.close();
