/**
 * Customers or suppliers from a list of another program, with what is still open. First a check that says for each line what
 * will happen; then the same check again and the save, all or nothing. Data of somebody who is there already is never changed.
 */
import { createHash } from 'node:crypto';
import { financialYear, stateCodeOf } from '@godevsflow/shared/billing';
import { type z } from 'zod';
import { db, inTransaction, type Prisma } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { businessDay, parseCsv, toCsv } from '../../lib/csv';
import { AppError } from '../../lib/errors';
import { isDuplicateKey } from '../../lib/http';
import { newId } from '../../lib/ids';
import { customerSchema } from '../crm/customers';
import { supplierSchema } from '../purchasing/supplier-schema';
import { bookBills, branchFor, dayStart, lockStart, type NewBill, numberKey, type Start, startOf, type Who } from './opening.service';
import { cell, type Column, nameFits, nameKey, norm, phoneKey, readAmount, readDay, readHeadings, readPhone } from './sheet';

export const MAX_ROWS = 5000;
/** Why a person has to decide. */
export const REASONS = ['archived', 'gstin', 'phone', 'name', 'two_names', 'minus'] as const;
export type Reason = (typeof REASONS)[number];
/** Use the one there is (the first, or this one), make a new one, or leave the lines out. */
export type Decision = 'use' | 'new' | 'skip' | (string & {});
export interface ImportInput { csv: string; branchId?: string; /** What a minus sign means in this file. */ minus?: 'advance' | 'bill'; decisions?: Record<string, string>; all?: Partial<Record<Reason, string>> }
export type LineResult = 'new' | 'exists' | 'decide' | 'problem' | 'left_out';
export interface LineOut { line: number; name: string; result: LineResult; reason?: Reason; message?: string; /** The line whose number carries the decision: the first of this person. */ decideAt?: number; candidates?: { id: string; name: string; phone?: string; city?: string }[]; billMinor?: number; advanceMinor?: number; number?: string }

type Data = z.infer<typeof customerSchema> & z.infer<typeof supplierSchema>;
type Known = { id: string; name: string; phone: string | null; gstin: string | null; archivedAt: Date | null; address: unknown };
interface Bill extends Omit<NewBill, 'partyId'> { line: number }
interface Line { line: number; name: string; phone?: string; gstin?: string; data?: Data; bills: Bill[]; problem?: string; /** The problem is with the person, so none of their lines can be used. */ about?: 'person'; minus?: boolean }
interface Person { lines: Line[]; name: string; phone?: string; gstin?: string; data: Data }
export interface Plan {
  lines: LineOut[];
  people: { action: 'create' | 'revive' | 'use'; id?: string; dropPhone?: boolean; person: Person }[];
  columns: { known: string[]; unknown: string[] }; sampleDate?: { text: string; day: string };
  head: string[]; raw: Map<number, string[]>;
}

const hash = (...parts: string[]) => createHash('sha256').update(parts.join('\u0000')).digest('hex');
/** Of the content alone: line ends and spaces at the end do not make another file. */
const contentOf = (csv: string) => csv.replace(/^\ufeff/, '').replace(/[ \t]*\r?\n/g, '\n').trim();
const yes = (s: string) => (/^(y|yes|true|1|taken|claimed)$/i.test(s) ? true : /^(n|no|false|0|not taken)$/i.test(s) ? false : undefined);

function readLine(r: string[], line: number, at: Map<Column, number>, o: { who: Who; start: Start; minus?: 'advance' | 'bill'; seenDate: (text: string, day: string) => void }): Line {
  const get = (k: Column) => cell(r, at.get(k));
  const out: Line = { line, name: get('name'), bills: [] };
  try {
    if (!out.name) throw new Error('The name is missing');
    if (/^(grand )?total\b/.test(norm(out.name)) && !get('phone') && !get('number')) throw new Error('This looks like the line with the total');
    out.phone = readPhone(get('phone'));
    const days = get('days').replace(/\s*days?$/i, '');
    if (days && !/^\d{1,3}$/.test(days)) throw new Error(`Credit days "${get('days')}" must be a number of days`);
    const limit = readAmount(get('limit'), 'The credit limit');
    if (limit?.side) throw new Error(`The credit limit "${get('limit')}" cannot be negative`);
    const address = { line1: get('address') || undefined, city: get('city') || undefined, state: get('state') || undefined, postalCode: get('pin') || undefined };
    if (address.state && !stateCodeOf(address.state)) throw new Error(`"${address.state}" is not a state of India we know. Write it in full`);
    const parsed = (o.who === 'customer' ? customerSchema : supplierSchema).safeParse({
      name: out.name, phone: out.phone, email: get('email'), gstin: get('gstin').replace(/\s/g, ''), notes: get('notes') || undefined, ...(Object.values(address).some(Boolean) ? { address } : {}),
      ...(o.who === 'customer' ? { group: get('group') || undefined, creditLimitMinor: limit?.minor ?? 0, creditDays: Number(days || 0) } : { paymentTermsDays: Number(days || 0) }),
    });
    if (!parsed.success) { const i = parsed.error.issues[0]!; throw new Error(i.path[0] === 'name' ? `The name: ${i.message.toLowerCase()}` : i.message); }
    out.data = parsed.data as Data;
    out.gstin = out.data.gstin;
  } catch (e) {
    return { ...out, problem: (e as Error).message, about: 'person' };
  }
  try {
    const amounts: { kind: 'bill' | 'advance'; minor: number }[] = [];
    const add = (kind: 'bill' | 'advance', minor?: number) => { if (minor) amounts.push({ kind, minor }); };
    /** Debit is what a customer owes; with a supplier it is the advance. */
    const bySide = (side: 'dr' | 'cr') => ((side === 'dr') === (o.who === 'customer') ? 'bill' : 'advance');
    const amount = readAmount(get('amount'));
    const word = get('side');
    if (word && !/^(dr|cr|debit|credit)\.?$/i.test(word)) throw new Error(`"${word}" is neither Dr nor Cr`);
    if (amount) {
      const side = word ? (/^d/i.test(word) ? 'dr' : 'cr') : amount.side;
      if (word && amount.side === 'minus') throw new Error(`"${get('amount')}" has a minus sign and "${word}". Use one of them`);
      if (word && amount.side && amount.side !== side) throw new Error(`"${get('amount')}" and "${word}" contradict each other`);
      if (side === 'minus' && !o.minus) out.minus = true;
      add(side === 'minus' ? (o.minus ?? 'advance') : side ? bySide(side) : 'bill', amount.minor);
    }
    for (const [k, side] of [['debit', 'dr'], ['credit', 'cr']] as const) {
      const v = readAmount(get(k));
      if (v?.side) throw new Error(`"${get(k)}" in the column ${k} must be a plain amount`);
      add(bySide(side), v?.minor);
    }
    const advance = readAmount(get('advance'), 'The advance');
    if (advance?.side === 'minus') throw new Error('The advance cannot be negative');
    add('advance', advance?.minor);
    if (amounts.filter((a) => a.kind === 'bill').length > 1 || amounts.filter((a) => a.kind === 'advance').length > 1) throw new Error('This line has two amounts of the same kind');

    const number = get('number');
    if (number.length > 60) throw new Error('The bill number has at most 60 letters');
    const day = readDay(get('date'), 'The bill date');
    if (day) o.seenDate(get('date'), day);
    const due = readDay(get('due'), 'The due date');
    if (!amounts.length) {
      if (number || due) throw new Error('This bill has no open amount');
      return out;
    }
    const date = day ? dayStart(day) : dayStart(businessDay(o.start.bookedAt));
    if (date >= o.start.startsAt) throw new Error(`The bill date ${get('date')} is not before your start date`);
    if (due && dayStart(due) < date) throw new Error('The bill is due before its own date');
    const tax = readAmount(get('tax'), 'The GST amount');
    if (tax?.side) throw new Error('The GST amount cannot be negative');
    const rate = get('rate').replace(/\s*%$/, '');
    if (rate && (!/^\d{1,2}(\.\d{1,2})?$/.test(rate) || Number(rate) > 40)) throw new Error(`GST rate "${get('rate')}" is not a rate we can read`);
    const taken = get('taken');
    if (taken && yes(taken) === undefined) throw new Error(`"${taken}": write yes or no for the GST credit`);
    out.bills = amounts.map((a) => ({
      line, kind: a.kind, number: number || (a.kind === 'bill' ? 'Opening balance' : 'Advance'), date, dueDate: a.kind === 'bill' && due ? dayStart(due) : null, amountMinor: a.minor,
      taxMinor: tax?.minor ?? null, taxRate: rate ? Math.round(Number(rate) * 100) : null, creditTaken: o.who === 'supplier' && taken ? yes(taken) : null,
    }));
  } catch (e) {
    return { ...out, bills: [], problem: (e as Error).message };
  }
  return out;
}

/** Lines of one person together: the same number, or the same name without a second number to tell them apart. */
function together(lines: Line[]): Person[] {
  const people: Person[] = [];
  const byPhone = new Map<string, Person[]>();
  const byName = new Map<string, Person[]>();
  const put = (m: Map<string, Person[]>, k: string, p: Person) => { const l = m.get(k); if (!l) m.set(k, [p]); else if (!l.includes(p)) l.push(p); };
  // Lines with a number first, so that a line without one finds them wherever it stands.
  for (const l of [...lines].sort((a, b) => Number(!a.phone && !a.gstin) - Number(!b.phone && !b.gstin) || a.line - b.line)) {
    const same = byName.get(nameKey(l.name)) ?? [];
    const own = same.filter((p) => (!l.phone || !p.phone || phoneKey(p.phone) === phoneKey(l.phone)) && (!l.gstin || !p.gstin || p.gstin === l.gstin));
    if (own.length > 1 && !l.phone && !l.gstin) { l.problem = `There are ${own.length} different people named ${l.name}. Add the phone number`; l.about = 'person'; continue; }
    let p = own[0];
    if (!p) { p = { lines: [], name: l.name, data: l.data! }; people.push(p); }
    p.lines.push(l);
    // What one line leaves empty, another may say.
    p.data = { ...(Object.fromEntries(Object.entries(l.data!).filter(([, v]) => v !== undefined)) as Data), ...(Object.fromEntries(Object.entries(p.data).filter(([, v]) => v !== undefined && v !== 0)) as Data) };
    p.phone ??= l.phone;
    p.gstin ??= l.gstin;
    put(byName, nameKey(l.name), p);
    if (p.phone) put(byPhone, phoneKey(p.phone), p);
  }
  for (const p of people) p.lines.sort((a, b) => a.line - b.line);
  return people.sort((a, b) => a.lines[0]!.line - b.lines[0]!.line);
}

const billKey = (party: string, b: { kind: string; date: Date; number: string }, fyStart: number) => [party, b.kind, financialYear(b.date, fyStart), numberKey(b.number)].join('|');

/** What would happen with this file as things are now. Reads only. */
export async function planImport(ctx: Ctx, who: Who, start: Start, input: ImportInput): Promise<Plan> {
  const [head = [], ...rows] = parseCsv(input.csv);
  const { at, unknown } = readHeadings(head);
  if (!at.has('name')) throw new AppError('VALIDATION_FAILED', 'The first row must have headings, with one called "Name" or "Party name"', { fields: { csv: 'No Name column' } });
  const filled = rows.map((r, i) => ({ r, line: i + 2 })).filter(({ r }) => r.length);
  if (!filled.length) throw new AppError('VALIDATION_FAILED', 'The file has headings, but no lines', { fields: { csv: 'Empty' } });
  if (filled.length > MAX_ROWS) throw new AppError('VALIDATION_FAILED', `Send at most ${MAX_ROWS.toLocaleString('en-IN')} lines in one file`, { fields: { csv: 'Too many rows' } });

  let sampleDate: Plan['sampleDate'];
  const lines = filled.map(({ r, line }) => readLine(r, line, at, { who, start, minus: input.minus, seenDate: (text, day) => { if (!sampleDate || (Number(sampleDate.day.slice(8)) > 12 && Number(day.slice(8)) <= 12)) sampleDate = { text, day }; } }));
  // A person whose own data has a problem cannot be made from the other lines: these would lose the phone number or GSTIN.
  const broken = new Map<string, number>();
  for (const l of lines) if (l.about === 'person' && l.name) broken.set(nameKey(l.name), broken.get(nameKey(l.name)) ?? l.line);
  for (const l of lines) if (!l.problem && broken.has(nameKey(l.name)) && !l.phone) { l.problem = `Line ${broken.get(nameKey(l.name))} of the same name has a problem. Correct that one first`; l.about = 'person'; }
  const people = together(lines.filter((l) => l.about !== 'person'));

  const select = { id: true, name: true, phone: true, gstin: true, archivedAt: true, address: true } as const;
  const [known, revivable, booked]: [Known[], Set<string>, Set<string>] = await Promise.all([
    who === 'customer' ? db().customer.findMany({ select }) : db().supplier.findMany({ where: { archivedAt: null }, select }),
    // Archived only because their file was undone: the corrected file brings them back.
    db().migrationRow.findMany({ where: { result: 'created', customerId: { not: null }, customer: { archivedAt: { not: null } }, batch: { state: 'undone' } }, select: { customerId: true } }).then((r) => new Set(r.map((x) => x.customerId!))),
    db().openingBill.findMany({ where: { undoneAt: null, ...(who === 'customer' ? { customerId: { not: null } } : { supplierId: { not: null } }) }, select: { customerId: true, supplierId: true, kind: true, financialYear: true, numberKey: true } })
      .then((r) => new Set(r.map((b) => [b.customerId ?? b.supplierId, b.kind, b.financialYear, b.numberKey].join('|')))),
  ]);
  const index = (key: (k: Known) => string) => { const m = new Map<string, Known[]>(); for (const k of known) { const v = key(k); if (v) m.set(v, [...(m.get(v) ?? []), k]); } return m; };
  const byPhone = index((k) => phoneKey(k.phone));
  const byGstin = index((k) => k.gstin ?? '');
  const byName = index((k) => (k.archivedAt ? '' : nameKey(k.name)));

  const out: LineOut[] = [];
  const plans: Plan['people'] = [];
  const firstWithPhone = new Map<string, Plan['people'][number]>();
  const inFile = new Set<string>();
  const say = (l: Line, x: Partial<LineOut> & { result: LineResult }) => out.push({
    line: l.line, name: l.name, ...x,
    ...(x.result === 'problem' ? {} : { number: l.bills[0]?.number, billMinor: l.bills.find((b) => b.kind === 'bill')?.amountMinor, advanceMinor: l.bills.find((b) => b.kind === 'advance')?.amountMinor }),
  });
  for (const l of lines) if (l.about === 'person') say(l, { result: 'problem', message: l.problem });

  const mayCreate = ctx.can(who === 'customer' ? 'crm.customer.create' : 'purchasing.supplier.create');
  const mayCredit = !ctx.heldBack.includes('wholesale.dealer.') ? ctx.can('wholesale.credit.approve') : true;
  for (const p of people) {
    const key = phoneKey(p.phone);
    const samePhone = key ? (byPhone.get(key) ?? []) : [];
    const live = samePhone.filter((k) => !k.archivedAt);
    const gone = samePhone.filter((k) => k.archivedAt);
    const sameGstin = p.gstin ? (byGstin.get(p.gstin) ?? []).filter((k) => !k.archivedAt) : [];
    // The same name counts only when there is no number that tells the two apart.
    const sameName = (byName.get(nameKey(p.name)) ?? []).filter((k) => !(p.phone && k.phone) && !(p.gstin && k.gstin));
    const twin = key ? firstWithPhone.get(key) : undefined;

    let plan: Plan['people'][number] | null = null;
    let ask: { reason: Reason; message: string; found: Known[] } | null = null;
    if (twin) ask = { reason: 'two_names', message: `${twin.person.name} in line ${twin.person.lines[0]!.line} has the same phone number`, found: [] };
    else if (who === 'customer' && live[0]) plan = { action: 'use', id: live[0].id, person: p };
    else if (who === 'customer' && gone[0]) {
      if (revivable.has(gone[0].id)) plan = { action: 'revive', id: gone[0].id, person: p };
      else ask = { reason: 'archived', message: `The phone number belongs to ${gone[0].name}, who is archived`, found: gone };
    } else if (who === 'supplier' && [...live, ...sameGstin].some((k) => nameFits(k.name, p.name))) plan = { action: 'use', id: [...live, ...sameGstin].find((k) => nameFits(k.name, p.name))!.id, person: p };
    else if (live.length) ask = { reason: 'phone', message: `${live[0]!.name} has the same phone number`, found: live };
    else if (sameGstin.length) ask = { reason: 'gstin', message: `${sameGstin[0]!.name} has the same GSTIN. Branches of one company may share it`, found: sameGstin };
    else if (sameName.length) ask = { reason: 'name', message: 'Somebody with this name is there already, and no number tells them apart', found: sameName };
    else plan = { action: 'create', person: p };

    const usable = p.lines.filter((l) => !l.problem);
    let asked: Partial<LineOut> | null = null;
    for (const l of p.lines) if (l.problem) say(l, { result: 'problem', message: l.problem });
    if (ask) {
      const said = input.decisions?.[String(p.lines[0]!.line)] ?? input.all?.[ask.reason];
      const pick = said === 'use' ? ask.found[0] : ask.found.find((k) => k.id === said);
      const candidates = ask.found.slice(0, 5).map((k) => ({ id: k.id, name: k.name, phone: k.phone ?? undefined, city: (k.address as { city?: string } | null)?.city }));
      asked = { reason: ask.reason, message: ask.message, decideAt: p.lines[0]!.line, candidates };
      if (said === 'skip') { for (const l of usable) say(l, { result: 'left_out', ...asked }); continue; }
      if (said === 'new') plan = { action: 'create', /* A phone number can stand once per customer. */ dropPhone: who === 'customer' && ['two_names', 'archived'].includes(ask.reason), person: p };
      else if (said === 'use' && twin) plan = twin;
      else if (pick) plan = { action: 'use', id: pick.id, person: p };
      else {
        for (const l of usable) say(l, { result: 'decide', ...asked });
        continue;
      }
    }
    if (!plan) continue;
    if (plan.action !== 'use' && plan !== twin) {
      const no = !mayCreate ? `Your role cannot add ${who}s` : p.data.creditLimitMinor && !mayCredit ? 'Only somebody who may approve credit can set a credit limit' : null;
      if (no) { for (const l of usable) say(l, { result: 'problem', message: no }); continue; }
    }
    const party = plan.id ?? `file:${plan.person.lines[0]!.line}`;
    const kept: Line[] = [];
    for (const l of usable) {
      if (l.minus) { say(l, { result: 'decide', reason: 'minus', message: 'Programs use the minus sign differently. Say what it means in this file' }); continue; }
      const keys = l.bills.map((b) => billKey(party, b, ctx.settings.fyStartMonth));
      const twice = l.bills.find((_b, i) => inFile.has(keys[i]!));
      const there = l.bills.find((_b, i) => booked.has(keys[i]!));
      if (there) { say(l, { result: 'problem', message: `${there.number} of ${p.name} is booked already` }); continue; }
      if (twice) { say(l, { result: 'problem', message: ['Opening balance', 'Advance'].includes(twice.number) ? 'A second amount for the same person needs a bill number' : `Bill ${twice.number} is in the file twice` }); continue; }
      keys.forEach((k) => inFile.add(k));
      kept.push(l);
      // A question that was answered stays visible, so that the answer can be changed.
      say(l, { result: plan.action === 'use' ? 'exists' : 'new', ...(asked ?? {}) });
    }
    if (!kept.length) continue;
    if (plan === twin) { plan.person = { ...plan.person, lines: [...plan.person.lines, ...kept] }; continue; }
    const own = { ...plan, person: { ...p, lines: kept } };
    plans.push(own);
    if (key && !own.dropPhone && !firstWithPhone.has(key)) firstWithPhone.set(key, own);
  }
  out.sort((a, b) => a.line - b.line);
  return { lines: out, people: plans, columns: { known: [...at.keys()], unknown }, sampleDate, head, raw: new Map(filled.map(({ r, line }) => [line, r])) };
}

/** Changes when the file, a decision, or anything in the business that matters for it has changed since the check. */
const tokenOf = (who: Who, start: Start, branchId: string, plan: Plan, input: ImportInput) =>
  hash(who, start.day, branchId, contentOf(input.csv), input.minus ?? '', JSON.stringify(plan.lines), JSON.stringify(plan.people.map((p) => [p.action, p.id, p.dropPhone, p.person.lines.map((l) => l.line)])));

const count = (plan: Plan, r: LineResult) => plan.lines.filter((l) => l.result === r).length;
const MANY = 300;
function reportOf(who: Who, start: Start, branchId: string, plan: Plan, input: ImportInput) {
  const bills = plan.people.flatMap((p) => p.person.lines.flatMap((l) => l.bills));
  const sum = (kind: string) => bills.filter((b) => b.kind === kind).reduce((a, b) => a + b.amountMinor, 0);
  const left = plan.lines.filter((l) => l.result === 'problem' || l.result === 'left_out');
  let ok = 0;
  return {
    token: tokenOf(who, start, branchId, plan, input), rows: plan.raw.size, columns: plan.columns, sampleDate: plan.sampleDate,
    counts: { new: count(plan, 'new'), exists: count(plan, 'exists'), decide: count(plan, 'decide'), problem: count(plan, 'problem'), leftOut: count(plan, 'left_out') },
    people: { new: plan.people.filter((p) => p.action !== 'use').length, existing: plan.people.filter((p) => p.action === 'use').length },
    bills: bills.filter((b) => b.kind === 'bill').length, billsMinor: sum('bill'), advances: bills.filter((b) => b.kind === 'advance').length, advancesMinor: sum('advance'),
    /** Everything that needs a look, and the first of the others. */
    lines: plan.lines.filter((l) => l.reason || l.result === 'problem' || ok++ < MANY),
    /** The lines left out as they came, with the reason, to correct and send again. */
    leftOut: left.length ? toCsv([[...plan.head, 'Reason'], ...left.map((l) => [...plan.head.map((_h, i) => plan.raw.get(l.line)?.[i] ?? ''), l.message ?? 'Left out'])]) : null,
  };
}

export async function checkImport(ctx: Ctx, who: Who, input: ImportInput) {
  const setup = await db().openingSetup.findFirst();
  if (!setup) throw new AppError('INVALID_STATE', 'Choose your start date first');
  if (setup.status === 'finished') throw new AppError('INVALID_STATE', 'Moving in is finished. The owner can open it again, with a reason.', { finished: true });
  const start = startOf(setup);
  const branchId = await branchFor(input.branchId);
  return reportOf(who, start, branchId, await planImport(ctx, who, start, input), input);
}

/** Saves what the check showed: everything of the file that was not left out, or nothing. */
export async function saveImport(ctx: Ctx, who: Who, input: ImportInput & { token: string; idempotencyKey?: string }) {
  return inTransaction(async (tx) => {
    const start = await lockStart();
    const branchId = await branchFor(input.branchId);
    const fingerprint = hash(who, contentOf(input.csv));
    const saved = await tx.migrationBatch.findFirst({ where: { fingerprint, state: 'saved' }, select: { createdAt: true } });
    if (saved) throw new AppError('CONFLICT', `This file was saved already on ${businessDay(saved.createdAt)}. Undo it first if you want to send it again.`, { alreadySaved: true });
    const plan = await planImport(ctx, who, start, input);
    const report = reportOf(who, start, branchId, plan, input);
    if (report.token !== input.token) throw new AppError('CONFLICT', 'Something changed since the check. Check the file again.', { checkAgain: true });
    if (report.counts.decide) throw new AppError('VALIDATION_FAILED', `Decide the ${report.counts.decide} open lines first, or leave them out`, { fields: { decisions: 'Open' } });
    if (!plan.people.length) throw new AppError('VALIDATION_FAILED', 'No line of this file can be saved', { fields: { csv: 'Nothing to save' } });

    const batchId = newId();
    const people = plan.people.map((p) => ({ ...p, id: p.id ?? newId() }));
    const dataOf = ({ person, dropPhone }: Plan['people'][number]) => {
      const { address, phone, measurements: _m, priceListId: _p, ...rest } = person.data;
      return { ...rest, phone: dropPhone ? undefined : (person.phone ?? phone), gstin: person.gstin, address: address ? (address as Prisma.InputJsonValue) : undefined, stateCode: stateCodeOf(person.gstin) ?? stateCodeOf(address?.state) };
    };
    const again = (e: unknown) => { throw isDuplicateKey(e) ? new AppError('CONFLICT', 'Something changed since the check. Check the file again.', { checkAgain: true }) : e; };
    const fresh = people.filter((p) => p.action === 'create').map((p) => ({ id: p.id, ...dataOf(p) }));
    if (who === 'customer') await tx.customer.createMany({ data: fresh as Prisma.CustomerCreateManyInput[] }).catch(again);
    else await tx.supplier.createMany({ data: fresh as Prisma.SupplierCreateManyInput[] });
    for (const p of people.filter((x) => x.action === 'revive')) await tx.customer.update({ where: { id: p.id }, data: { ...(dataOf(p) as Prisma.CustomerUncheckedUpdateInput), archivedAt: null } }).catch(again);
    // "Bring back" somebody archived.
    if (who === 'customer') await tx.customer.updateMany({ where: { id: { in: people.filter((p) => p.action === 'use').map((p) => p.id) }, archivedAt: { not: null } }, data: { archivedAt: null } });

    const ref = (id: string) => (who === 'customer' ? { customerId: id } : { supplierId: id });
    const batch = await tx.migrationBatch.create({
      data: {
        id: batchId, kind: who === 'customer' ? 'customers' : 'suppliers', fingerprint, branchId, rowCount: report.rows, createdCount: report.people.new, usedCount: report.people.existing, leftOutCount: report.counts.problem + report.counts.leftOut,
        billsMinor: report.billsMinor, advancesMinor: report.advancesMinor, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, createdByName: ctx.userName,
      },
    }).catch(again);
    await tx.migrationRow.createMany({
      data: [
        ...people.flatMap((p) => p.person.lines.map((l) => ({ batchId, lineNo: l.line, result: p.action === 'use' ? ('used' as const) : ('created' as const), ...ref(p.id) }))),
        ...plan.lines.filter((l) => l.result === 'problem' || l.result === 'left_out').map((l) => ({ batchId, lineNo: l.line, result: 'left_out' as const })),
      ],
    });
    const bills = people.flatMap((p) => p.person.lines.flatMap((l) => l.bills.map(({ line: _l, ...b }) => ({ ...b, partyId: p.id }))));
    if (bills.length) await bookBills(ctx, who, start, { id: batchId, branchId: branchId, memo: `Opening balances of ${who}s, from a list` }, bills);
    return { batch, report, fingerprint };
  }, { timeoutMs: 120_000 });
}

/** A file to fill in, with the headings the reader knows and two made-up lines. Their dates are before the start, so that the sample itself passes the check. */
export function sampleSheet(who: Who, startDay: string) {
  const day = (back: number) => new Date(Date.parse(`${startDay}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10).split('-').reverse().join('/');
  return toCsv([
    ['Name', 'Phone', 'GSTIN', 'Address', 'City', 'State', 'Pin code', ...(who === 'customer' ? ['Credit limit', 'Credit days'] : ['Payment terms']), 'Bill number', 'Bill date', 'Due date', 'Amount', 'Advance', 'GST amount', 'GST rate', ...(who === 'supplier' ? ['GST credit taken'] : [])],
    ['Example Stores', '98765 00000', '', '12 Example Street', 'Salem', 'Tamil Nadu', '636001', ...(who === 'customer' ? ['50000', '30'] : ['30']), '1021', day(60), day(30), '8,000.00', '', '1,220.34', '18', ...(who === 'supplier' ? ['yes'] : [])],
    ['Example Stores', '98765 00000', '', '', '', '', '', ...(who === 'customer' ? ['', ''] : ['']), '1044', day(20), '', '4,500.00', '', '', '', ...(who === 'supplier' ? [''] : [])],
  ]);
}
