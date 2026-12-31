/** Read-only counts for decision G. SELECT only, in one read-only transaction that is rolled back. Prints counts and the last 8 signs of business ids, never names, mails, GSTINs or numbers of bills.
 *  usage: node assess.mjs <name of the setting with the address> */
import { createRequire } from 'node:module';
const pg = createRequire(new URL('../../apps/api/', import.meta.url))('pg');
const c = new pg.Client({ connectionString: process.env[process.argv[2]], options: '-c default_transaction_read_only=on -c statement_timeout=30000 -c lock_timeout=2000', application_name: 'read-only-assessment' });
await c.connect();
const rows = async (s) => (await c.query(s)).rows;
const GST = `COALESCE(b.gstin,'') = '' AND COALESCE(o.gstin,'') = ''`;
const Q = {
  '1 GST on goods received from a supplier without GSTIN': `SELECT r."organizationId" o, count(*)::int n, sum(CASE r.kind::text WHEN 'return' THEN -r."taxMinor" ELSE r."taxMinor" END)::text paise FROM purchase_receipts r WHERE r.status::text='posted' AND r."taxMinor">0 AND COALESCE(r."supplierGstin",'')='' GROUP BY 1`,
  '2 GST credit on goods received by a shop without GSTIN': `SELECT r."organizationId" o, count(*)::int n, sum(CASE r.kind::text WHEN 'return' THEN -r."taxMinor" ELSE r."taxMinor" END)::text paise FROM purchase_receipts r JOIN branches b ON b.id=r."branchId" JOIN organizations o ON o.id=r."organizationId" WHERE r.status::text='posted' AND r."taxMinor">0 AND ${GST} GROUP BY 1`,
  '3 GST of expenses on account 1300, shop without GSTIN': `SELECT e."organizationId" o, count(DISTINCT e.id)::int n, sum(l."debitMinor"-l."creditMinor")::text paise FROM journal_lines l JOIN journal_entries e ON e.id=l."entryId" JOIN organizations o ON o.id=e."organizationId" LEFT JOIN branches b ON b.id=e."branchId" WHERE l."accountCode"='1300' AND ${GST} GROUP BY 1`,
  '4 contractor bills with GST claimed, shop without GSTIN': `SELECT r."organizationId" o, count(*)::int n, sum(r."taxMinor")::text paise FROM ra_bills r JOIN projects p ON p.id=r."projectId" JOIN branches b ON b.id=p."branchId" JOIN organizations o ON o.id=r."organizationId" WHERE r.itc AND r."taxMinor">0 AND r.status::text NOT IN ('draft','submitted','rejected','reversed') AND ${GST} GROUP BY 1`,
  '5 shoes and clothes since 22 Sep 2025 at a rate that does not fit the price': `SELECT s."organizationId" o, count(*)::int n, sum(l."cgstMinor"+l."sgstMinor"+l."igstMinor")::text paise FROM sales_invoice_lines l JOIN sales_invoices s ON s.id=l."invoiceId" WHERE s.kind::text='invoice' AND s.status::text<>'void' AND s.date>='2025-09-21T18:30:00Z' AND l."taxRate">0 AND l."qtyMilli">0 AND (l.hsn LIKE '61%' OR l.hsn LIKE '62%' OR (l.hsn LIKE '64%' AND l.hsn NOT LIKE '6406%')) AND l."taxRate" <> CASE WHEN l."taxableMinor"*1000.0/l."qtyMilli" > 250000 THEN 1800 ELSE 500 END GROUP BY 1`,
  '6 cancelled bills whose delivery note is still open': `SELECT s."organizationId" o, count(*)::int n FROM sales_invoices s JOIN delivery_challans d ON d."invoiceId"=s.id AND d."organizationId"=s."organizationId" WHERE s.status::text='void' AND d.status::text<>'cancelled' GROUP BY 1`,
  '7 bills made between 00:00 and 05:30 (wrong day in old files)': `SELECT "organizationId" o, count(*)::int n FROM sales_invoices WHERE (date AT TIME ZONE 'Asia/Kolkata')::time < '05:30' AND (date AT TIME ZONE 'Asia/Kolkata')::time > '00:00' GROUP BY 1`,
  '10a more than 20,000 bills in all (register was cut)': `SELECT "organizationId" o, count(*)::int n FROM sales_invoices GROUP BY 1 HAVING count(*)>20000`,
  '10b more than 2,000 items (trade reports were cut)': `SELECT "organizationId" o, count(*)::int n FROM products GROUP BY 1 HAVING count(*)>2000`,
  '11 exports that hang since more than 15 minutes': `SELECT "organizationId" o, count(*)::int n FROM job_runs WHERE status::text IN ('queued','running') AND "updatedAt" < now() - interval '15 minutes' GROUP BY 1`,
};
try {
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const [s] = await rows(`SELECT current_setting('transaction_read_only') ro, pg_is_in_recovery() replica, to_char(now() AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') t`);
  if (s.ro !== 'on') throw new Error('not read only');
  console.log(`read only: ${s.ro}, ${s.t} IST`);
  const orgs = await rows(`SELECT o.id, o.status::text status, (o."createdAt")::date::text made, COALESCE(u.email ~* '\\.(demo|test|example)$' OR u.email ~* '@example\\.', false) demo, u."emailVerifiedAt" IS NOT NULL ok, (SELECT count(*)::int FROM sales_invoices s WHERE s."organizationId"=o.id) bills, (SELECT max(date)::date::text FROM sales_invoices s WHERE s."organizationId"=o.id) last FROM organizations o LEFT JOIN users u ON u.id=o."ownerUserId" ORDER BY 3`);
  const demo = new Map(orgs.map((o) => [o.id, o.demo]));
  const [t] = await rows(`SELECT (SELECT count(*)::int FROM sales_invoices) bills, (SELECT count(*)::int FROM products) items, (SELECT count(*)::int FROM delivery_challans) challans, (SELECT count(*)::int FROM job_runs) runs, (SELECT count(*)::int FROM purchase_receipts) receipts`);
  console.log(`businesses ${orgs.length}: demo ${orgs.filter((o) => o.demo).length}, others ${orgs.filter((o) => !o.demo).length}`, JSON.stringify(t));
  const say = (label, r) => console.log(`${label}: ${r.length} businesses (${r.filter((x) => !demo.get(x.o)).length} not demo)${r.map((x) => `\n    ${x.o.slice(-8)}${demo.get(x.o) ? ' demo' : ''}  ${x.n ?? ''}${x.paise !== undefined ? `  Rs ${(Number(x.paise) / 100).toFixed(2)}` : ''}${x.more ?? ''}`).join('')}`);
  for (const [k, q] of Object.entries(Q)) say(k, await rows(q));
  // Numbers: the same choice of rule as the app, for each open branch.
  const branches = await rows(`SELECT b."organizationId" o, b.id, COALESCE(b.code,'') code, s."numberRules" rules FROM branches b JOIN organizations o ON o.id=b."organizationId" LEFT JOIN business_settings s ON s."organizationId"=b."organizationId" WHERE b."archivedAt" IS NULL`);
  const issued = await rows(`SELECT "organizationId" o, count(*)::int n, count(*) FILTER (WHERE length(number)>16)::int long, count(*) FILTER (WHERE length(number)>16 AND date>='2026-03-31T18:30:00Z')::int longyear, count(*) FILTER (WHERE length(number)>16 AND COALESCE("customerGstin",'')<>'')::int b2b, max(length(number))::int most FROM sales_invoices GROUP BY 1`);
  const next = new Map(), soon = new Map();
  for (const b of branches) for (const series of ['INV', 'CN']) {
    const mine = (b.rules ?? []).filter((r) => r.series === series);
    const r = mine.find((x) => x.branchId === b.id) ?? mine.find((x) => !x.branchId) ?? { pattern: `${series}/{BRANCH}/{FY}/{SEQ}`, pad: 5 };
    const text = (d) => r.pattern.replace('{BRANCH}', b.code).replace('{FY}', '26-27').replace('{SEQ}', '9'.repeat(d)).replace(/\/\//g, '/').length;
    const len = text(Math.max(1, r.pad ?? 5)), at6 = text(Math.max(6, r.pad ?? 5));
    if (len > 16) next.set(b.o, Math.max(len, next.get(b.o) ?? 0)); else if (at6 > 16) soon.set(b.o, at6);
  }
  const past = new Map(issued.map((i) => [i.o, i]));
  say('F1 the next bill number has more than 16 characters', [...next].map(([o, len]) => ({ o, n: `${len} characters`, more: `; bills ${past.get(o)?.n ?? 0}, too long ${past.get(o)?.long ?? 0}, this year ${past.get(o)?.longyear ?? 0}, to a customer with GSTIN ${past.get(o)?.b2b ?? 0}` })));
  say('F2 fits now, too long from bill 1,00,000 of the year', [...soon].filter(([o]) => !next.has(o)).map(([o, len]) => ({ o, n: `${len} characters` })));
  say('F3 has too long numbers from before, the next one fits', issued.filter((i) => i.long && !next.has(i.o)).map((i) => ({ o: i.o, n: i.long })));
  console.log('not demo:'); for (const o of orgs.filter((x) => !x.demo)) console.log(`    ${o.id.slice(-8)} ${o.status} since ${o.made}, mail confirmed ${o.ok}, bills ${o.bills}, last ${o.last ?? 'none'}`);
} finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
