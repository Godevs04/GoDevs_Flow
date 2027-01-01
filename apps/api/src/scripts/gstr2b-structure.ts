/**
 * Looks at one GSTR-2B file and prints only its form: names of parts, how many entries, and whether the program can read it.
 * Never a name, GSTIN, bill number, date or amount, so the output can be shared. Nothing is saved or sent.
 * For a real file follow docs/compliance/GSTR_2B_REAL_FILE_TEST.md.
 *
 *   apps/api/node_modules/.bin/tsx apps/api/src/scripts/gstr2b-structure.ts /Volumes/GSTR2B-TEST/file.json
 */
import { readFileSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPortalStatement, TAX_HEADS } from '@godevsflow/shared/billing';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A name of a part is short, plain and has at most one digit, as in b2b. Anything else could be data that stands where a name should. */
const plain = (k: string) => (/^[A-Za-z_]{1,30}$|^(?=.{2,30}$)[A-Za-z_]+\d[A-Za-z_]*$/.test(k) ? k : '(hidden name)');

/** Every path with how often it occurs and the kinds of value there. */
function paths(v: unknown, at: string, out: Map<string, { n: number; kinds: Set<string> }>) {
  const row = out.get(at) ?? { n: 0, kinds: new Set<string>() };
  row.n++;
  row.kinds.add(Array.isArray(v) ? 'list' : v === null ? 'null' : typeof v === 'string' ? (v === '' ? 'empty text' : 'text') : typeof v);
  out.set(at, row);
  if (Array.isArray(v)) v.forEach((x) => paths(x, `${at}[]`, out));
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) paths(x, at ? `${at}.${plain(k)}` : plain(k), out);
}
/** Messages of the reader name the bill. Here they must not. */
const hide = (m: string) => m.replace(/\b(Bill|Note) .* of [0-9A-Z]{15}/gs, '$1 (hidden)').replace(/[0-9]{2}[A-Z0-9]{13}/g, '(hidden)').replace(/“([^”]*)”/g, (_, k: string) => `“${plain(k)}”`);

export function describeFile(text: string): string[] {
  const lines: string[] = [];
  let root: unknown;
  try {
    root = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return ['Not JSON, or broken.'];
  }
  const found = new Map<string, { n: number; kinds: Set<string> }>();
  paths(root, '', found);
  lines.push('PARTS: path, how many, kinds');
  for (const [at, r] of found) lines.push(`  ${at || '(file)'}  ${r.n}  ${[...r.kinds].join('/')}`);
  try {
    const s = readPortalStatement(text);
    const count = new Map<string, number>();
    for (const d of s.documents) { const k = `${d.kind}, ${d.available}${d.reverseCharge ? ', reverse charge' : ''}`; count.set(k, (count.get(k) ?? 0) + 1); }
    lines.push('READ: yes', ...[...count].map(([k, n]) => `  ${k}: ${n}`), `  repeated: ${s.repeated}`, `  counted ${s.counted}, the summary says ${s.expected ?? 'nothing'}`);
    lines.push('NOT USED OR NOT CHECKED:', ...(s.leftOut.length ? s.leftOut.map((x) => `  ${x.section.split(':').map(plain).join(':')}: ${x.count}`) : ['  nothing']));
    // Do our sums per tax agree with the totals of the portal? Only yes or no is said.
    const data = isObj(root) && isObj(root.data) ? root.data : (root as Obj);
    const totals = isObj(data.itcsumm) && isObj(data.itcsumm.itcavl) && isObj(data.itcsumm.itcavl.nonrevsup) ? data.itcsumm.itcavl.nonrevsup : {};
    lines.push('OUR SUMS AND THE TOTALS OF THE FILE (available, no reverse charge):');
    // Not for corrected bills: the totals hold only the difference to the first bill, the lists the whole new amount.
    for (const section of ['b2b', 'ecom']) {
      const t = totals[section];
      if (!isObj(t) || !isObj(data.docdata)) { lines.push(`  ${section}: no total in the file`); continue; }
      const own = readPortalStatement(JSON.stringify({ ...data, docdata: { [section]: data.docdata[section] }, docRejdata: undefined })).documents.filter((d) => d.available === 'yes' && !d.reverseCharge);
      const same = TAX_HEADS.every((h) => Math.abs(own.reduce((n, d) => n + d[h], 0) - Math.round(Number(t[h] ?? 0) * 100)) <= 100);
      lines.push(`  ${section}: ${same ? 'agree' : 'DIFFER'}`);
    }
  } catch (e) {
    lines.push(`READ: no. ${hide(e instanceof Error ? e.message : 'Unknown reason')}`);
  }
  return lines;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = resolve(fileURLToPath(import.meta.url), '../../../../..');
  const given = process.argv[2];
  if (!given) { console.error('Give the path of one file.'); process.exit(2); }
  const path = realpathSync(given);
  if (path.startsWith(repo + sep) && !path.includes(`${sep}fixtures${sep}`)) { console.error('This file lies inside the project, which is public on GitHub. Move it out first. Nothing was read.'); process.exit(2); }
  console.log(describeFile(readFileSync(path, 'utf8')).join('\n'));
}
