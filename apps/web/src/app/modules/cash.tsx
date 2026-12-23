import { useState } from 'react';
import { ApiError } from '../../lib/api';
import { dateTime, money } from '../../lib/format';
import { Button, Checkbox, Dialog } from '../../ui';

/** Cash paid while a shift is open leaves the drawer, unless the person says it came from elsewhere. */
export function DrawerChoice({ shift, value, onChange }: { shift: 'open' | 'none' | 'unknown'; value: boolean; onChange: (v: boolean) => void }) {
  if (shift === 'unknown') return null;
  if (shift === 'none') return <p className="text-[12.5px] text-ink-3">You have no cash shift open at this branch, so this is written in the books only and no drawer changes.</p>;
  return <Checkbox checked={value} onChange={(e) => onChange(e.target.checked)} label="Paid from my open cash drawer" description="Turn off if the money came from somewhere else, such as the office safe." />;
}

interface Match { id?: string; reason: string; at: string; amountMinor?: number }
interface Question { kind: 'written' | 'paid'; match: Match; message: string; resend: (answer: object) => void }

/** Asks whether two entries of the same amount in one shift are the same money, so cash never leaves the drawer twice. */
export function useCashQuestion() {
  const [q, setQ] = useState<Question | null>(null);
  /** True when the refusal was this question; the caller then shows no error. */
  const ask = (e: unknown, resend: (answer: object) => void) => {
    if (!(e instanceof ApiError)) return false;
    const written = e.details?.cashMatch as Match | undefined;
    const paid = e.details?.paidMatch as Match | undefined;
    if (!written && !paid) return false;
    setQ({ kind: written ? 'written' : 'paid', match: (written ?? paid)!, message: e.message, resend });
    return true;
  };
  const answer = (a: object) => { q?.resend(a); setQ(null); };
  const dialog = q && (
    <Dialog open onClose={() => setQ(null)} title="Is this the same money?"
      footer={q.kind === 'written'
        ? <><Button onClick={() => answer({ separateCash: true })}>No, other money</Button><Button variant="primary" data-autofocus onClick={() => answer({ cashMovementId: q.match.id })}>Yes, the same</Button></>
        : <><Button onClick={() => answer({ separateCash: true })}>No, other money</Button><Button variant="primary" data-autofocus onClick={() => setQ(null)}>Yes, don&apos;t add it</Button></>}>
      <p>{q.kind === 'written'
        ? <>This shift already has a cash out of {q.match.amountMinor ? <b className="tabular">{money(q.match.amountMinor)}</b> : 'this amount'}:</>
        : <>This amount already left the drawer when it was recorded:</>}</p>
      <p className="mt-2 rounded-control bg-sunken px-3 py-2"><span className="font-medium text-ink">{q.match.reason}</span><span className="block text-[12.5px] text-ink-3">{dateTime(q.match.at)}</span></p>
      <p className="mt-2 text-[13px]">{q.kind === 'written' ? 'If it is the same money, it is matched and nothing more leaves the drawer.' : 'If it is the same money, there is nothing more to enter.'}</p>
    </Dialog>
  );
  return { ask, dialog };
}
