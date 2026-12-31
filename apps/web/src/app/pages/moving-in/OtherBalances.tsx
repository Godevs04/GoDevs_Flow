import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, indiaDay, money } from '../../../lib/format';
import { Button, Checkbox, ErrorState, Field, Input, MoneyInput, Panel, Select, TableSkeleton, toast } from '../../../ui';
import { CancelDialog } from '../../modules/CancelDialog';
import { type OpeningState, useOpeningChanged } from './api';

type Head = 'cgst' | 'sgst' | 'igst' | 'cess';
interface Accounts {
  batchId: string | null; items: { code: string; name: string; side: 'debit' | 'credit'; amountMinor: number | null }[];
  gstCredit: { allowed: boolean; entered: Record<Head, number> | null; confirmedAt: string | null; checkedOn: string | null };
}
/** Asked for by name, because nearly every shop has them. The others are chosen from the list. */
const USUAL = ['1000', '1010', '1020'];
const HINT: Record<string, string> = { 1000: 'Counted on the evening before the start', 1010: 'As on the bank statement of that day', 1020: 'Card and UPI money not yet paid out to your bank', 1500: 'What it cost when you bought it', 1590: 'Added up until the start', 2100: 'Not yet paid with the last return', 2101: 'Not yet paid with the last return', 2102: 'Not yet paid with the last return' };
const HEAD: Record<Head, string> = { cgst: 'CGST', sgst: 'SGST', igst: 'IGST', cess: 'Cess' };
interface Row { key: string; code?: string; name: string; side?: 'own' | 'owe'; amount: number | null; minus: boolean; error?: string }

export function OtherBalances({ s }: { s: OpeningState }) {
  const q = useQuery({ queryKey: ['opening', 'accounts'], queryFn: () => tenantApi.get<Accounts>('/opening/accounts') });
  if (q.isLoading) return <Panel title="Cash, bank and others"><TableSkeleton rows={4} cols={2} /></Panel>;
  if (q.isError || !q.data) return <Panel title="Cash, bank and others"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  return <Form key={`${q.data.batchId}-${q.data.gstCredit.confirmedAt}`} data={q.data} open={s.status === 'open'} />;
}

function Form({ data, open }: { data: Accounts; open: boolean }) {
  const changed = useOpeningChanged();
  const [rows, setRows] = useState<Row[]>(() => data.items.filter((a) => a.amountMinor !== null || USUAL.includes(a.code)).map((a) => ({ key: a.code, code: a.code, name: a.name, amount: a.amountMinor === null ? null : Math.abs(a.amountMinor), minus: (a.amountMinor ?? 0) < 0 })));
  const [credit, setCredit] = useState<Record<Head, number | null>>(data.gstCredit.entered ?? { cgst: null, sgst: null, igst: null, cess: null });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const confirmed = Boolean(data.gstCredit.confirmedAt);
  const upd = (key: string, x: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...x } : r)));
  const used = rows.filter((r) => r.amount);
  const save = useMutation({
    mutationFn: () => tenantApi.put<Accounts>('/opening/accounts', {
      accounts: used.map((r) => ({ ...(r.code ? { code: r.code } : { name: r.name.trim(), side: r.side }), amountMinor: r.minus ? -r.amount! : r.amount })),
      ...(Object.values(credit).some(Boolean) ? { gstCredit: Object.fromEntries(Object.entries(credit).map(([k, v]) => [k, v ?? 0])) } : {}),
    }),
    onSuccess: () => { changed(); toast.success('Balances saved'); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  const side = (r: Row) => data.items.find((a) => a.code === r.code)?.side ?? (r.side === 'owe' ? 'credit' : 'debit');
  const list = (title: string, which: 'debit' | 'credit') => {
    const mine = rows.filter((r) => side(r) === which);
    return mine.length > 0 && (
      <fieldset className="space-y-3">
        <legend className="mb-2 text-[13px] font-semibold text-ink-2">{title}</legend>
        {mine.map((r) => {
          const error = errors[`accounts.${used.indexOf(r)}`];
          return (
            <div key={r.key} className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
              {r.code ? <Field label={r.name} hint={HINT[r.code]} error={error} className="min-w-0 grow basis-60">{(f) => <MoneyInput {...f} value={r.amount} onChange={(amount) => upd(r.key, { amount })} />}</Field> : (
                <>
                  <Field label="Name of the account" className="min-w-0 grow basis-60">{(f) => <Input {...f} maxLength={80} placeholder="Loan from Canara Bank" value={r.name} onChange={(e) => upd(r.key, { name: e.target.value })} />}</Field>
                  <Field label="Amount" error={error} className="min-w-0 grow basis-40">{(f) => <MoneyInput {...f} value={r.amount} onChange={(amount) => upd(r.key, { amount })} />}</Field>
                </>
              )}
              {r.code === '1010' && <Checkbox className="self-center pt-3 text-[13px]" label="Overdrawn" checked={r.minus} onChange={(e) => upd(r.key, { minus: e.target.checked })} />}
              {!USUAL.includes(r.code ?? '') && <Button size="sm" variant="ghost" className="mt-7" aria-label={`Remove ${r.name || 'this account'}`} icon={<Trash2 className="size-3.5" />} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} />}
            </div>
          );
        })}
      </fieldset>
    );
  };
  const rest = data.items.filter((a) => !rows.some((r) => r.code === a.code));
  const incomplete = rows.some((r) => !r.code && r.amount && r.name.trim().length < 2);
  return (
    <>
      <Panel title="Cash, bank and others">
        <p className="mb-4 text-[13.5px]">Balances of the evening before your start. What customers and suppliers owe and the stock are not entered here: they come from their own steps. Saving again replaces the whole list.</p>
        <fieldset disabled={!open || confirmed} className="max-w-xl space-y-5">
          {list('What you have', 'debit')}
          {list('What you owe', 'credit')}
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Add another account" className="min-w-0 grow basis-60">{(f) => (
              <Select {...f} value="" onChange={(e) => {
                const v = e.target.value; const a = data.items.find((x) => x.code === v);
                setRows((rs) => [...rs, a ? { key: a.code, code: a.code, name: a.name, amount: null, minus: false } : { key: `new-${Date.now()}`, name: '', side: v as 'own' | 'owe', amount: null, minus: false }]);
              }}>
                <option value="" disabled>Choose</option><option value="owe">A loan or other debt, with its own name</option><option value="own">Something else you have, with its own name</option>
                {rest.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
              </Select>
            )}</Field>
            <Plus className="mb-2.5 size-4 text-ink-3" aria-hidden />
          </div>
          {data.gstCredit.allowed && (
            <fieldset>
              <legend className="text-[13px] font-semibold text-ink-2">GST credit from before</legend>
              <p className="mt-1 mb-2 text-[13px] text-ink-3">As on the credit ledger of the GST portal. It is kept apart as “not checked” until you confirm it below. GoDevsFlow never claims it for you.</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{(Object.keys(HEAD) as Head[]).map((h) => <Field key={h} label={HEAD[h]}>{(f) => <MoneyInput {...f} value={credit[h]} onChange={(v) => setCredit((c) => ({ ...c, [h]: v }))} />}</Field>)}</div>
            </fieldset>
          )}
          {open && !confirmed && <Button variant="primary" disabled={incomplete || (!used.length && !Object.values(credit).some(Boolean) && !data.batchId)} loading={save.isPending} onClick={() => { setErrors({}); save.mutate(); }}>Save balances</Button>}
        </fieldset>
        {confirmed && open && <p className="mt-4 text-[13px] text-ink-3">The GST credit is confirmed. To change this list, take the confirmation back first.</p>}
      </Panel>
      {data.gstCredit.entered && <Credit data={data} />}
    </>
  );
}

function Credit({ data }: { data: Accounts }) {
  const changed = useOpeningChanged();
  const [day, setDay] = useState(indiaDay());
  const [sure, setSure] = useState(false);
  const [back, setBack] = useState(false);
  const total = Object.values(data.gstCredit.entered!).reduce((a, b) => a + b, 0);
  const confirm = useMutation({ mutationFn: () => tenantApi.post('/opening/gst-credit/confirm', { checkedOn: day }), onSuccess: () => { changed(); toast.success('GST credit confirmed'); }, onError: toast.error });
  return (
    <Panel title="GST credit: compare with the portal">
      {data.gstCredit.confirmedAt ? (
        <div className="flex flex-wrap items-center gap-3 text-[13.5px]"><p className="min-w-0 grow basis-64">{money(total)} was compared with the portal on {date(data.gstCredit.checkedOn)} and now stands in your input credit accounts. The GST summary here still shows only purchases booked in GoDevsFlow.</p><Button size="sm" onClick={() => setBack(true)}>Take back</Button></div>
      ) : (
        <div className="space-y-3">
          <p className="text-[13.5px]">Open the electronic credit ledger on the GST portal. If it shows the same amounts, {money(total)} in all, confirm it. If not, correct the list above.</p>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Looked up on" className="w-44">{(f) => <Input {...f} type="date" max={indiaDay()} value={day} onChange={(e) => setDay(e.target.value)} />}</Field>
            <Checkbox className="mb-2 text-[13px]" label="The portal shows these amounts" checked={sure} onChange={(e) => setSure(e.target.checked)} />
            <Button disabled={!sure || !day} loading={confirm.isPending} onClick={() => confirm.mutate()}>Confirm credit</Button>
          </div>
        </div>
      )}
      {back && <CancelDialog path="/opening/gst-credit/unconfirm" title="Take the confirmation back?" confirm="Take back" done="The credit is not confirmed any more" body={`${money(total)} goes back to the account “not checked”.`} refresh={['opening', 'accounts', 'journals', 'financials']} onClose={() => setBack(false)} />}
    </Panel>
  );
}
