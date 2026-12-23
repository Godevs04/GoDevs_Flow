import { router } from 'expo-router';
import { ScanLine } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/api/client';
import { useApi } from '@/api/hooks';
import { date, dateTime, humanize } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Field, IconButton, ListItem, Panel, StatusBadge, Txt } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { Scanner } from '@/ui/Scanner';
import { Screen } from '@/ui/screen';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

interface Found {
  serial: { serialNo: string; status: string; purchase?: { supplierName?: string } };
  product: { name: string; sku: string } | null;
  invoice: { id: string; number: string; date: string; customer?: { name?: string; phone?: string } } | null;
  jobs: { id: string; number: string; createdAt: string; complaint?: string; status: string }[];
  warranty: { until?: string; active: boolean; daysLeft: number | null };
}

/** Who bought this unit, when, and whether it is still covered. */
export default function Warranty() {
  const can = useCan();
  const [text, setText] = useState('');
  const [serial, setSerial] = useState('');
  const [scan, setScan] = useState(false);
  const q = useApi<Found>(`/warranty/${encodeURIComponent(serial)}`, undefined, { enabled: !!serial });
  const look = (v: string) => { const x = v.trim().toUpperCase(); setText(x); setSerial(x); };
  const d = q.data;
  return (
    <Screen>
      <TextInput label="Serial or IMEI" autoCapitalize="characters" autoCorrect={false} value={text} onChangeText={setText} returnKeyType="search" onSubmitEditing={() => look(text)} end={<IconButton icon={ScanLine} label="Scan serial number" tint={color.brand} onPress={() => setScan(true)} />} />
      <Button label="Look up" disabled={!text.trim()} loading={!!serial && q.isFetching} onPress={() => look(text)} />
      {!serial ? <EmptyState title="Ready for a serial number" body="Scan the unit or type its number." />
        : q.isError ? (q.error instanceof ApiError && q.error.status === 404 ? <EmptyState title={`No record of ${serial}`} body="Check the number on the device. Units bought elsewhere are not found." /> : <ErrorState error={q.error} onRetry={() => void q.refetch()} />)
        : !d ? <Skeleton /> : (
          <>
            <View style={s.head}>
              <Txt v="title">{d.product?.name ?? 'Unknown item'}</Txt>
              <StatusBadge {...(d.warranty.active ? { label: 'Under warranty', tone: 'positive' as const } : d.warranty.until ? { label: 'Warranty ended', tone: 'danger' as const } : { label: 'No warranty recorded', tone: 'neutral' as const })} />
            </View>
            <Panel><View style={s.pad}>
              <Field label="Covered until" value={d.warranty.until ? date(d.warranty.until) : '—'} strong /><Field label="Unit" value={humanize(d.serial.status)} />
              {d.invoice ? <><Field label="Sold on" value={date(d.invoice.date)} /><Field label="Bill" value={d.invoice.number} /><Field label="Customer" value={[d.invoice.customer?.name ?? 'Walk-in customer', d.invoice.customer?.phone].filter(Boolean).join(', ')} /></> : null}
              {d.serial.purchase?.supplierName ? <Field label="Bought from" value={d.serial.purchase.supplierName} /> : null}
            </View></Panel>
            {d.invoice && can('pos.sale.view') ? <Button kind="secondary" label="Open the bill" onPress={() => router.push({ pathname: '/sales/[id]', params: { id: d.invoice?.id ?? '' } })} /> : null}
            {can('electronics.claim.create') ? <Button kind="secondary" label="Claim from supplier" onPress={() => router.push({ pathname: '/supplier-claims/new', params: { serial: d.serial.serialNo } })} /> : null}
            {d.jobs.length ? <Panel title="Repairs">{d.jobs.map((j, i) => <ListItem key={j.id} first={!i} title={j.complaint ?? j.number} sub={j.number} meta={dateTime(j.createdAt)} value={humanize(j.status)} />)}</Panel> : null}
          </>
        )}
      <Scanner open={scan} onClose={() => setScan(false)} onCode={(c) => { look(c); setScan(false); return Promise.resolve(null); }} />
    </Screen>
  );
}
const s = StyleSheet.create({ head: { gap: space.sm }, pad: { paddingVertical: space.sm } });
