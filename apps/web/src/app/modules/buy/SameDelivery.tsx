import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../../lib/api';
import { dateTime, money } from '../../../lib/format';
import { Button, Dialog, Field, Input } from '../../../ui';

interface LookAlike { id: string; why: 'same_bill' | 'same_goods' | 'same_order'; hidden?: true; number?: string; date?: string; supplierInvoiceNo?: string | null; totalMinor?: number; by?: string }
export interface SeparateFrom { receiptIds: string[]; reason: string }
interface Question { found: LookAlike[]; named: string[]; resend: (s: SeparateFrom) => void }
const WHY = { same_bill: 'Same bill number', same_goods: 'Same items and counts', same_order: 'Same order, within a day' };

/**
 * The server found receipts that look like the goods being entered, and saved nothing. The person says whether it is
 * the same delivery; if not, the answer names those receipts and gives a reason, which is kept.
 */
export function useSameDelivery() {
  const [q, setQ] = useState<Question | null>(null);
  const [reason, setReason] = useState('');
  /** True when the refusal was this question; the caller then shows no error. */
  const ask = (e: unknown, resend: (s: SeparateFrom) => void, before?: SeparateFrom) => {
    const found = e instanceof ApiError && e.code === 'POSSIBLE_DUPLICATE' ? (e.details?.duplicates as LookAlike[] | undefined) : undefined;
    if (!found) return false;
    setQ({ found, named: before?.receiptIds ?? [], resend });
    return true;
  };
  const close = () => setQ(null);
  const dialog = q && (
    <Dialog open onClose={close} title="Is this the same delivery?"
      footer={<>
        <Button disabled={reason.trim().length < 3} onClick={() => { q.resend({ receiptIds: [...new Set([...q.named, ...q.found.map((x) => x.id)])], reason: reason.trim() }); close(); }}>No, another delivery</Button>
        <Button variant="primary" data-autofocus onClick={close}>Yes, don&apos;t save it</Button>
      </>}>
      <p>{q.found.length === 1 ? 'A receipt that looks like these goods is' : 'Receipts that look like these goods are'} already saved. Nothing has been saved now.</p>
      <ul className="mt-2 space-y-2">{q.found.map((x) => (
        <li key={x.id} className="rounded-control bg-sunken px-3 py-2 text-[13px]">
          {x.hidden ? <p className="font-medium text-ink">A receipt in a branch you cannot open</p> : (
            <>
              <p className="flex items-center justify-between gap-3 font-medium text-ink">
                <Link to={`/app/purchases/${x.id}`} target="_blank" className="inline-flex items-center gap-1 font-mono text-brand hover:underline">{x.number}<ExternalLink className="size-3.5" aria-label="opens in a new tab" /></Link>
                <span className="tabular">{money(x.totalMinor ?? 0)}</span>
              </p>
              <p className="text-[12.5px] text-ink-3">{[x.date && dateTime(x.date), x.by && `by ${x.by}`, x.supplierInvoiceNo && `bill ${x.supplierInvoiceNo}`].filter(Boolean).join(' · ')}</p>
            </>
          )}
          <p className="text-[12.5px] text-ink-2">{WHY[x.why]}</p>
        </li>
      ))}</ul>
      <Field label="If these are other goods, how do you know?" className="mt-3" hint="Kept in the audit log">{(f) => <Input {...f} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Second van for the same bill" />}</Field>
    </Dialog>
  );
  return { ask, dialog };
}
