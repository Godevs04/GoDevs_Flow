/**
 * Shoe sizes. A size is stored as the shop writes it on the box, in the system of the design. Other systems are only
 * shown beside it as a help: makers differ, so an equivalent is never used to find, order or exchange a pair.
 */
export const SIZE_SYSTEMS = ['UK', 'US', 'EU', 'CM'] as const;
export type SizeSystem = (typeof SIZE_SYSTEMS)[number];
export const SIZE_GROUPS = ['men', 'women', 'unisex', 'kids'] as const;
export type SizeGroup = (typeof SIZE_GROUPS)[number];

/** Usual sizes offered when a design is set up. Any other may be typed. */
export const USUAL_SIZES: Record<SizeSystem, Record<SizeGroup, readonly string[]>> = {
  UK: { men: ['6', '7', '8', '9', '10', '11'], women: ['3', '4', '5', '6', '7', '8'], unisex: ['4', '5', '6', '7', '8', '9', '10'], kids: ['8', '9', '10', '11', '12', '13'] },
  US: { men: ['7', '8', '9', '10', '11', '12'], women: ['5', '6', '7', '8', '9', '10'], unisex: ['5', '6', '7', '8', '9', '10', '11'], kids: ['9', '10', '11', '12', '13'] },
  EU: { men: ['40', '41', '42', '43', '44', '45'], women: ['36', '37', '38', '39', '40', '41'], unisex: ['37', '38', '39', '40', '41', '42', '43', '44'], kids: ['26', '27', '28', '29', '30', '31'] },
  CM: { men: ['25', '26', '27', '28', '29'], women: ['22', '23', '24', '25', '26'], unisex: ['23', '24', '25', '26', '27', '28'], kids: ['16', '17', '18', '19', '20'] },
};

const half = (n: number) => Math.round(n * 2) / 2;
/** Length of the last in cm. One UK or US size is a third of an inch, one EU size two thirds of a cm. */
const LAST: Record<SizeSystem, (n: number, g: SizeGroup) => number> = {
  UK: (n, g) => ((n + (g === 'kids' ? 12 : 25)) / 3) * 2.54,
  US: (n, g) => LAST.UK(n - (g === 'women' ? 2 : g === 'kids' ? 0.5 : 1), g),
  EU: (n) => n / 1.5,
  CM: (n) => n + 1.5,
};
const FROM_LAST: Record<SizeSystem, (cm: number, g: SizeGroup) => number> = {
  UK: (cm, g) => half((cm / 2.54) * 3 - (g === 'kids' ? 12 : 25)),
  US: (cm, g) => half((cm / 2.54) * 3 - (g === 'kids' ? 12 : 25) + (g === 'women' ? 2 : g === 'kids' ? 0.5 : 1)),
  EU: (cm) => Math.round(cm * 1.5),
  CM: (cm) => half(cm - 1.5),
};

/** Roughly the same size in the other systems, or null when the size is not a number. For display with SIZE_NOTE only. */
export function aboutTheSame(size: string, system: SizeSystem, group: SizeGroup = 'unisex'): Record<SizeSystem, string> | null {
  const n = Number(size);
  if (!size.trim() || !Number.isFinite(n) || n <= 0) return null;
  const last = LAST[system](n, group);
  return Object.fromEntries(SIZE_SYSTEMS.map((s) => [s, s === system ? size : String(FROM_LAST[s](last, group))])) as Record<SizeSystem, string>;
}
export const SIZE_NOTE = 'Approximate. Makers differ, so check the size on the box.';

const LETTERS = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '2XL', '3XL', '4XL', '5XL'];
/** 6, 6.5, 7, 10 in that order, then S, M, L, then words. */
export function compareSizes(a: string, b: string): number {
  const [x, y] = [Number.parseFloat(a), Number.parseFloat(b)];
  const [nx, ny] = [/^\d/.test(a) && !/^\dXL/i.test(a), /^\d/.test(b) && !/^\dXL/i.test(b)];
  if (nx && ny) return x - y || a.localeCompare(b);
  if (nx !== ny) return nx ? -1 : 1;
  const [i, j] = [LETTERS.indexOf(a.toUpperCase()), LETTERS.indexOf(b.toUpperCase())];
  return i >= 0 && j >= 0 ? i - j : i !== j ? j - i : a.localeCompare(b);
}

export const isSizeAxis = (name: string) => /^(size|uk|us|eu)$/i.test(name.trim());
export const isColourAxis = (name: string) => /^colou?r$/i.test(name.trim());

/** The sizes of a design as people expect them: colour by colour, and in each colour from the smallest size up. For `sort`. */
export function compareVariants(a: Record<string, string>, b: Record<string, string>): number {
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .sort((x, y) => Number(isSizeAxis(x)) - Number(isSizeAxis(y)) || Number(isColourAxis(y)) - Number(isColourAxis(x)) || x.localeCompare(y));
  for (const name of names) {
    const [x, y] = [a[name] ?? '', b[name] ?? ''];
    const by = x === y ? 0 : isSizeAxis(name) ? compareSizes(x, y) : x.localeCompare(y, undefined, { numeric: true });
    if (by) return by;
  }
  return 0;
}

const COLOUR: Record<string, string> = { black: 'BLK', white: 'WHT', brown: 'BRN', blue: 'BLU', red: 'RED', grey: 'GRY', gray: 'GRY', tan: 'TAN', navy: 'NVY', beige: 'BEI', green: 'GRN', yellow: 'YLW', pink: 'PNK', gold: 'GLD', silver: 'SLV', maroon: 'MRN', olive: 'OLV', cream: 'CRM', orange: 'ORG', purple: 'PRP' };
const plain = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
const codeOf = (axis: string, v: string) => {
  if (isColourAxis(axis)) return COLOUR[v.trim().toLowerCase()] ?? v.trim().split(/[\s/-]+/).map((w) => COLOUR[w.toLowerCase()] ?? plain(w).slice(0, 3)).join('');
  if (/^\d+(\.\d+)?$/.test(v.trim())) { const [w, d] = v.trim().split('.'); return w!.padStart(2, '0') + (d ? `H${d === '5' ? '' : d}` : ''); }
  return plain(v).slice(0, 5) || 'X';
};
/** Endings for the SKUs of new variants, colour before size: Black 7 is BLK-07. Always different from each other and from `taken`. */
export function variantCodes(combos: readonly Record<string, string>[], base: string, taken: ReadonlySet<string> = new Set()): string[] {
  const used = new Set(taken);
  return combos.map((c) => {
    const order = Object.keys(c).sort((a, b) => Number(isSizeAxis(a)) - Number(isSizeAxis(b)) || Number(isColourAxis(b)) - Number(isColourAxis(a)));
    const wanted = `${base}-${order.map((k) => codeOf(k, c[k]!)).join('-')}`;
    let sku = wanted;
    for (let n = 2; used.has(sku); n++) sku = `${wanted}-${n}`;
    used.add(sku);
    return sku;
  });
}

/** "Black / 7", in the order of the item's name. The stored attributes keep no order of their own. */
export function variantLabel(item: { name: string; attributes?: Record<string, string> | null }): string {
  const values = Object.values(item.attributes ?? {}).filter(Boolean);
  if (!values.length) return item.name;
  const tail = item.name.includes(' — ') ? item.name.slice(item.name.lastIndexOf(' — ') + 3) : '';
  const same = [...values].sort().join(' / ') === tail.split(' / ').sort().join(' / ');
  if (same) return tail;
  const keys = Object.keys(item.attributes!).filter((k) => item.attributes![k]);
  return keys.sort((a, b) => Number(isSizeAxis(a)) - Number(isSizeAxis(b))).map((k) => item.attributes![k]).join(' / ');
}
