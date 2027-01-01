import { claimQuestions, CREDIT_FOUND, creditStep, likelyMonth, monthName, returnMonths, type CreditMatch, type CreditStepAsk } from '@godevsflow/shared/billing';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { postOnceError, useApi, usePostOnce, useWrite, writeError } from '@/api/hooks';
import type { GstCredit, GstCreditPage } from '@/api/types';
import { date, money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Field, Notice, Panel, StatusBadge, TextLink, Txt } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { ConfirmationDialog, toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';
import { Toggle } from '@/ui/Toggle';

export const FoundBadge = ({ match }: { match: CreditMatch }) => <StatusBadge {...CREDIT_FOUND[match.result]} />;
const MonthField = ({ months, value, onChange }: { months: string[]; value: string; onChange: (m: string) => void }) => (
  <SelectField label="In the GST return for" value={value} onChange={onChange} options={months.map((m) => ({ value: m, label: monthName(m) }))} />
);

/** Asks what the law wants a person to know before a claim, then claims all chosen bills together or none. */
export function ClaimSheet({ items, onClose, onDone }: { items: GstCredit[]; onClose: () => void; onDone: () => void }) {
  const months = returnMonths(items);
  const [month, setMonth] = useState(() => likelyMonth(months));
  const [received, setReceived] = useState(false);
  const [forBusiness, setForBusiness] = useState(false);
  const [seen, setSeen] = useState(false);
  const missing = items.filter((c) => c.match.result === 'missing').length;
  const total = items.reduce((a, c) => a + c.claimableMinor, 0);
  const say = claimQuestions(items.length, missing);
  const claim = usePostOnce('/gst-credits/claim', () => { toast(`${money(total)} claimed for ${monthName(month)}`); onDone(); });
  const go = () => {
    if (!received || !forBusiness || (missing > 0 && !seen)) return toast('Confirm each point first', 'error');
    claim.mutate({ items: items.map((c) => ({ creditId: c.id, amountMinor: c.claimableMinor })), returnMonth: month, received, forBusiness, seenOnPortal: missing > 0 && seen });
  };
  return (
    <ConfirmationDialog open title={`Claim ${money(total)} GST of ${items.length} ${items.length === 1 ? 'purchase' : 'purchases'}?`} confirm="Claim" loading={claim.isPending} onClose={onClose} onConfirm={go}>
      <MonthField months={months} value={month} onChange={setMonth} />
      <Toggle label={say.received} value={received} onChange={setReceived} />
      <Toggle label={say.forBusiness} hint={say.forBusinessHint} value={forBusiness} onChange={setForBusiness} />
      {say.seen ? <Toggle label={say.seen} hint={say.seenHint} value={seen} onChange={setSeen} /> : null}
      <Txt v="small" c={color.ink3}>{say.note}</Txt>
      {claim.isError ? <Notice tone="danger">{postOnceError(claim.error)}</Notice> : null}
    </ConfirmationDialog>
  );
}

/** Give back, claim again, book as a cost, or take a claim back. */
export function StepSheet({ credit, ask, onClose }: { credit: GstCredit; ask: CreditStepAsk; onClose: () => void }) {
  const months = returnMonths([credit]);
  const [month, setMonth] = useState(() => likelyMonth(months));
  const [reason, setReason] = useState('');
  const step = creditStep(ask, credit, date(credit.claimUntil));
  const save = useWrite(() => api.post(step.path, step.send({ month, reason: reason.trim() })), () => { toast('Saved'); onClose(); });
  return (
    <ConfirmationDialog open danger={step.asks !== 'month'} title={step.title} body={step.body} confirm={step.button} loading={save.isPending} onClose={onClose}
      onConfirm={() => (step.asks === 'reason' && reason.trim().length < 3 ? toast('Give a reason first', 'error') : save.mutate(undefined))}>
      {step.asks === 'month' ? <MonthField months={months} value={month} onChange={setMonth} /> : null}
      {step.asks === 'reason' ? <TextInput label="Reason" value={reason} onChangeText={setReason} maxLength={300} /> : null}
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
    </ConfirmationDialog>
  );
}

export const CreditSums = ({ c }: { c: GstCredit }) => (
  <>
    <Field label="Waiting" value={money(c.waitingMinor)} />
    <Field label="Claimed" value={money(c.claimedMinor)} />
    {c.givenBackMinor ? <Field label="Given back" value={money(c.givenBackMinor)} /> : null}
    {c.lostMinor ? <Field label="Booked as a cost" value={money(c.lostMinor)} /> : null}
  </>
);

/** On a goods receipt: where its GST stands. */
export function PurchaseGst({ receiptId }: { receiptId: string }) {
  const can = useCan();
  const q = useApi<GstCreditPage>('/gst-credits', { list: 'all', receiptId }, { enabled: can('accounting.gst.view') });
  const c = q.data?.items[0];
  if (!c) return null;
  return (
    <Panel title="GST of this purchase" action={<TextLink label="Open" onPress={() => router.push({ pathname: '/gst-credit/[id]', params: { id: c.id } })} />}>
      <View style={s.pad}><CreditSums c={c} /><Field label="GSTR-2B" value={<FoundBadge match={c.match} />} /></View>
    </Panel>
  );
}
const s = StyleSheet.create({ pad: { paddingVertical: space.sm } });
