import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Printer, Share2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, ApiError } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { FullInvoice, Invoice } from '@/api/types';
import { lineText, OffersGiven } from '@/features/sales/offers';
import { printInvoice, shareInvoice } from '@/features/sales/share';
import { NO_SHIFT, useNoShift } from '@/features/sales/shift';
import { dateTime, humanize, money, qty } from '@/lib/format';
import { errorText, useCan } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { QueryScreen } from '@/ui/screen';
import { ConfirmationDialog, toast } from '@/ui/sheet';
import { statusBadge } from '@/ui/status';
import { color, space, type } from '@/ui/theme';
import { Totals } from '../pos/checkout';

const METHOD: Record<string, string> = { upi: 'UPI', credit_note: 'Store credit' };
export default function InvoiceScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const can = useCan();
  const q = useApi<{ invoice: FullInvoice; returns: Invoice[] }>(`/sales/${id}`);
  const [busy, setBusy] = useState<'share' | 'print' | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  const noShift = useNoShift(voiding ? q.data?.invoice.branchId : undefined);
  const cancel = useWrite(() => api.post<{ cancelledChallans?: { number: string; ewayBillNo?: string | null }[] }>(`/sales/${id}/void`, { reason: reason.trim() }), () => { setVoiding(false); toast('Invoice voided'); });
  // A challan that had not left is cancelled with the bill. Its e-way bill is with the government; only the shop can cancel it there.
  const loads = cancel.data?.cancelledChallans ?? [];
  const eway = loads.flatMap((c) => (c.ewayBillNo ? [c.ewayBillNo] : []));
  const run = async (kind: 'share' | 'print') => {
    setBusy(kind);
    try { await (kind === 'share' ? shareInvoice(id) : printInvoice(id)); } catch (e) {
      // Closing the print sheet is reported as an error; it is not one.
      if (!/did not complete|cancel/i.test(errorText(e))) toast(errorText(e), 'error');
    } finally { setBusy(null); }
  };
  return (
    <QueryScreen query={q}>
      {({ invoice: v, returns }) => {
        const credit = v.kind === 'credit_note';
        const live = !credit && v.status !== 'void';
        const returnable = live && v.lines.some((l) => !l.nonReturnable && l.qtyMilli > (l.returnedQtyMilli ?? 0));
        return (
          <>
            <Stack.Screen options={{ title: credit ? 'Credit note' : 'Invoice' }} />
            {fresh ? <Notice tone="positive">Sale saved.{v.changeMinor ? ` Give back ${money(v.changeMinor)}.` : ''}</Notice> : null}
            <View style={s.head}><Txt style={type.figure}>{money(v.totalMinor)}</Txt><StatusBadge {...statusBadge(credit ? 'return' : v.status)} /><Txt v="small" c={color.ink3}>{v.number} · {dateTime(v.date)}</Txt></View>
            <View style={s.actions}>
              <Button kind="secondary" icon={Share2} label="Share PDF" loading={busy === 'share'} disabled={!!busy} onPress={() => void run('share')} style={s.flex} />
              <Button kind="secondary" icon={Printer} label="Print" loading={busy === 'print'} disabled={!!busy} onPress={() => void run('print')} style={s.flex} />
            </View>
            {v.voidReason ? <Notice tone="danger">Voided: {v.voidReason}</Notice> : null}
            {loads.length ? <Notice tone={eway.length ? 'warning' : 'positive'}>{`Cancelled with it: challan ${loads.map((c) => c.number).join(', ')}.${eway.length ? ` Cancel e-way bill ${eway.join(', ')} on the government portal too.` : ''}`}</Notice> : null}
            <Panel title="Customer"><ListItem first title={v.customer?.name ?? 'Walk-in customer'} sub={v.customer?.phone} {...(v.customerId && can('crm.customer.view') ? { chevron: true, onPress: () => router.push({ pathname: '/customers/[id]', params: { id: v.customerId ?? '' } }) } : {})} /></Panel>
            <Panel title="Items">{v.lines.map((l, i) => <ListItem key={l.lineNo} first={!i} title={l.name} sub={lineText(l)} meta={l.serialNos.length ? l.serialNos.join(', ') : l.returnedQtyMilli ? `${qty(l.returnedQtyMilli, l.unit)} returned` : null} value={money(l.totalMinor)} />)}</Panel>
            <OffersGiven offers={v.offers} />
            <Totals q={v} />
            <Panel title={credit ? 'Refund' : 'Payment'}><View style={s.pad}>
              {v.payments.map((p, i) => <Field key={i} label={METHOD[p.method] ?? humanize(p.method)} value={money(p.amountMinor)} />)}
              {v.changeMinor ? <Field label="Change given" value={money(v.changeMinor)} /> : null}
              {v.balanceMinor > 0 ? <Field label="Balance due" value={money(v.balanceMinor)} strong /> : null}
              <Field label={credit ? 'Issued by' : 'Billed by'} value={v.createdByName ?? '—'} />
              {v.originalNumber ? <Field label="Against" value={v.originalNumber} /> : null}
            </View></Panel>
            {returns.length ? <Panel title="Returns">{returns.map((r, i) => <ListItem key={r.id} first={!i} title={r.number} sub={dateTime(r.date)} value={money(r.totalMinor)} chevron onPress={() => router.push({ pathname: '/sales/[id]', params: { id: r.id } })} />)}</Panel> : null}
            {returnable && can('pos.sale.refund') && can('pos.sale.create') ? <Button kind="secondary" label="Exchange items" onPress={() => router.push({ pathname: '/sales/exchange/[id]', params: { id } })} /> : null}
            {returnable && can('pos.sale.refund') ? <Button kind="secondary" label="Return items" onPress={() => router.push({ pathname: '/sales/return/[id]', params: { id } })} /> : null}
            {live && can('pos.sale.void') ? <Button kind="quiet" label="Void this invoice" onPress={() => setVoiding(true)} /> : null}
            <ConfirmationDialog open={voiding} title="Void this invoice?" body={`${v.number} for ${money(v.totalMinor)} is cancelled, and its stock and accounts are reversed. This cannot be undone.`} confirm="Void invoice" danger loading={cancel.isPending} onClose={() => { setVoiding(false); cancel.reset(); }} onConfirm={() => (reason.trim().length >= 3 ? cancel.mutate() : toast('Give a reason first', 'error'))}>
              <TextInput label="Reason" value={reason} onChangeText={setReason} maxLength={300} />
              {noShift && v.payments.some((p) => p.method === 'cash' && p.amountMinor > 0) ? <Notice tone="warning">{`${NO_SHIFT}.`}</Notice> : null}
              {cancel.isError ? <Notice tone="danger">{`${writeError(cancel.error)}${cancel.error instanceof ApiError && cancel.error.details?.reason === 'goods_on_the_road' ? ' Dispatch is on the website.' : ''}`}</Notice> : null}
            </ConfirmationDialog>
          </>
        );
      }}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ head: { gap: space.sm }, actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 }, pad: { paddingVertical: space.sm } });
