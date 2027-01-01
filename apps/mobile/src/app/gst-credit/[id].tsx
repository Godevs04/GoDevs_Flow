import { CREDIT_DISCLAIMER, CREDIT_STEP, creditRemark, giveBackNote, monthName, TAX_HEADS, type CreditStepAsk } from '@godevsflow/shared/billing';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { GstCredit, GstCreditEntry } from '@/api/types';
import { ClaimSheet, CreditSums, FoundBadge, StepSheet } from '@/features/gst-credit';
import { date, money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, Txt } from '@/ui/base';
import { QueryScreen, Screen } from '@/ui/screen';
import { PermissionDeniedState } from '@/ui/states';
import { color, space, type } from '@/ui/theme';

export default function CreditOfAPurchase() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const allowed = can('accounting.gst.view');
  const manage = can('accounting.gst.manage');
  const [ask, setAsk] = useState<CreditStepAsk | { what: 'claim' } | null>(null);
  const q = useApi<GstCredit & { entries: GstCreditEntry[] }>(`/gst-credits/${id}`, undefined, { enabled: allowed });
  if (!allowed) return <Screen><PermissionDeniedState /></Screen>;
  return (
    <QueryScreen query={q}>
      {(c) => {
        const { receiptId } = c;
        const doc = c.match.document;
        const remark = creditRemark(c.match, c.supplierInvoiceNo);
        return (
          <>
            <View style={s.head}><Txt style={type.figure}>{money(c.waitingMinor || c.claimedMinor || c.givenBackMinor || c.lostMinor)}</Txt><FoundBadge match={c.match} /><Txt v="small" c={color.ink3}>{c.supplierName} · {c.number}</Txt></View>
            {c.toGiveBackMinor > 0 ? <Notice tone="warning">{giveBackNote(c.toGiveBackMinor)}</Notice> : null}
            <Panel><View style={s.pad}>
              <CreditSums c={c} />
              <Field label="Last day to claim" value={date(c.claimUntil)} />
              <Field label="Their bill" value={c.supplierInvoiceNo ?? 'No number entered'} />
              <Field label="Bill date" value={date(c.billDate)} />
              <Field label="Their GSTIN" value={c.supplierGstin ?? '—'} />
              {c.unpaidMinor ? <Field label="Unpaid" value={money(c.unpaidMinor)} /> : null}
            </View></Panel>
            <Panel title={`Compared with GSTR-2B${doc ? ` for ${monthName(doc.month)}` : ''}`}><View style={s.pad}>
              {remark ? <Txt v="small" c={color.ink2} style={s.text}>{remark}</Txt> : null}
              {TAX_HEADS.filter((h) => c.bill[h] || doc?.tax[h]).map((h) => <Field key={h} label={h === 'cess' ? 'Cess' : h.toUpperCase()} value={doc ? `${money(c.bill[h])} here, ${money(doc.tax[h])} there` : money(c.bill[h])} />)}
            </View></Panel>
            {c.entries.length ? <Panel title="What happened">{c.entries.map((e, i) => (
              <ListItem key={e.id} first={!i} title={`${CREDIT_STEP[e.step] ?? e.step}${e.returnMonth ? `, ${monthName(e.returnMonth)}` : ''}`} sub={[date(e.createdAt), e.createdByName, e.reason].filter(Boolean).join(' · ')} value={money(e.totalMinor)}
                meta={e.takenBack ? 'No longer counts' : manage && e.step === 'claim' ? 'Tap to take back' : undefined} {...(manage && e.step === 'claim' && !e.takenBack ? { chevron: true, onPress: () => setAsk({ what: 'unclaim', entry: e }) } : {})} />
            ))}</Panel> : null}
            {manage && c.claimableMinor > 0 ? <Button label={`Claim ${money(c.claimableMinor)}`} onPress={() => setAsk({ what: 'claim' })} /> : null}
            {manage && c.toGiveBackMinor > 0 ? <Button label={`Give back ${money(c.toGiveBackMinor)}`} onPress={() => setAsk({ what: 'give-back' })} /> : null}
            {manage && c.claimAgainMinor > 0 ? <Button label={`Claim ${money(c.claimAgainMinor)} again`} onPress={() => setAsk({ what: 'claim-again' })} /> : null}
            {receiptId && can('purchasing.receipt.view') ? <Button kind="secondary" label="See the purchase" onPress={() => router.push({ pathname: '/purchases/[id]', params: { id: receiptId } })} /> : null}
            {manage && c.waitingMinor > 0 ? <Button kind="quiet" label={c.late ? 'Book as a cost' : 'The goods are gone'} onPress={() => setAsk({ what: c.late ? 'late' : 'goods' })} /> : null}
            <Txt v="small" c={color.ink3}>{CREDIT_DISCLAIMER}</Txt>
            {ask?.what === 'claim' ? <ClaimSheet items={[c]} onClose={() => setAsk(null)} onDone={() => setAsk(null)} /> : ask ? <StepSheet credit={c} ask={ask} onClose={() => setAsk(null)} /> : null}
          </>
        );
      }}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ head: { gap: space.sm }, pad: { paddingVertical: space.sm }, text: { paddingHorizontal: space.lg, paddingBottom: space.sm } });
