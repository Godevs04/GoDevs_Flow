import { router, useLocalSearchParams } from 'expo-router';
import { ScanLine } from 'lucide-react-native';
import { useState } from 'react';
import { ApiError } from '@/api/client';
import { postOnceError, useApi, useDebounced, usePostOnce } from '@/api/hooks';
import type { Page, Party, Product } from '@/api/types';
import type { Claim } from '@/features/electronics/claims';
import { ProductSearch } from '@/features/sales/ProductSearch';
import { useCan, useSession } from '@/session/store';
import { Button, IconButton, ListItem, Notice, Panel } from '@/ui/base';
import { BranchPicker, NeedBranch } from '@/ui/BranchPicker';
import { DatePicker, SearchInput, TextInput } from '@/ui/inputs';
import { Scanner } from '@/ui/Scanner';
import { Screen } from '@/ui/screen';
import { BottomSheet, toast } from '@/ui/sheet';
import { EmptyState, ErrorState, PermissionDeniedState, Skeleton } from '@/ui/states';
import { color } from '@/ui/theme';

export default function NewClaim() {
  const can = useCan();
  const { serial = '' } = useLocalSearchParams<{ serial?: string }>();
  const branchId = useSession((s) => s.branchId);
  const [f, setF] = useState({ serialNo: serial, problem: '', reference: '', expectedAt: '' });
  const [supplier, setSupplier] = useState<{ id: string; name: string } | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [sheet, setSheet] = useState<'supplier' | 'product' | 'scan' | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = usePostOnce<Claim>('/claims', (c) => { toast(`Claim ${c.number} started`); router.replace({ pathname: '/supplier-claims/[id]', params: { id: c.id } }); });
  const fields = save.error instanceof ApiError ? save.error.details?.fields ?? {} : {};
  if (!can('electronics.claim.create')) return <Screen><PermissionDeniedState /></Screen>;
  const body = { branchId, supplierId: supplier?.id, serialNo: f.serialNo.trim() || undefined, productId: f.serialNo.trim() ? undefined : product?.id, problem: f.problem.trim(), reference: f.reference.trim() || undefined, expectedAt: f.expectedAt || undefined };
  return (
    <Screen footer={<Button label="Start claim" disabled={!branchId || !supplier || f.problem.trim().length < 3 || (!body.serialNo && !product)} loading={save.isPending} onPress={() => save.mutate(body)} />}>
      {save.isError ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <BranchPicker />
      {branchId ? null : <NeedBranch what="A claim belongs to one branch." />}
      <TextInput label="Serial or IMEI" hint="Finds the product by itself" autoCapitalize="characters" autoCorrect={false} value={f.serialNo} onChangeText={set('serialNo')} error={fields.serialNo} end={<IconButton icon={ScanLine} label="Scan serial number" tint={color.brand} onPress={() => setSheet('scan')} />} />
      {f.serialNo.trim() ? null : <Panel title="Product"><ListItem first title={product?.name ?? 'Choose the product'} sub={product?.sku} chevron onPress={() => setSheet('product')} /></Panel>}
      <Panel title="Supplier or service centre"><ListItem first title={supplier?.name ?? 'Choose a supplier'} chevron onPress={() => setSheet('supplier')} /></Panel>
      <TextInput label="What is wrong" value={f.problem} onChangeText={set('problem')} maxLength={500} multiline error={fields.problem} />
      <TextInput label="Their reference (optional)" value={f.reference} onChangeText={set('reference')} maxLength={60} />
      <DatePicker label="Expected back (optional)" value={f.expectedAt} onChange={set('expectedAt')} />
      <SupplierSheet open={sheet === 'supplier'} onClose={() => setSheet(null)} onPick={(x) => { setSupplier(x); setSheet(null); }} />
      <BottomSheet open={sheet === 'product'} title="Choose the product" onClose={() => setSheet(null)} scroll={false}><ProductSearch onPick={(x) => { setProduct(x.product); setSheet(null); return null; }} /></BottomSheet>
      <Scanner open={sheet === 'scan'} onClose={() => setSheet(null)} onCode={(code) => { set('serialNo')(code.toUpperCase()); setSheet(null); return Promise.resolve(null); }} />
    </Screen>
  );
}

function SupplierSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (s: { id: string; name: string }) => void }) {
  const [q, setQ] = useState('');
  const list = useApi<Page<Party>>('/suppliers', { q: useDebounced(q.trim()), limit: 30 }, { enabled: open, keep: true });
  return (
    <BottomSheet open={open} title="Supplier" onClose={onClose}>
      <SearchInput value={q} onChange={setQ} placeholder="Search name or phone" />
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : !list.data ? <Skeleton rows={4} /> : list.data.items.length ? <Panel>{list.data.items.map((x, i) => <ListItem key={x.id} first={!i} title={x.name} sub={x.phone} onPress={() => onPick({ id: x.id, name: x.name })} />)}</Panel> : <EmptyState title="No supplier found" body="Suppliers are added on the website." />}
    </BottomSheet>
  );
}
