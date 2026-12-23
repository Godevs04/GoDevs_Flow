import { useLocalSearchParams } from 'expo-router';
import { useList } from '@/api/hooks';
import type { Movement } from '@/api/types';
import { dateTime, humanize, qty } from '@/lib/format';
import { useSession } from '@/session/store';
import { ListItem, Txt } from '@/ui/base';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { color } from '@/ui/theme';

export default function Movements() {
  const { productId, name } = useLocalSearchParams<{ productId?: string; name?: string }>();
  const branchId = useSession((s) => s.branchId);
  const list = useList<Movement>('/stock/movements', { productId, branchId });
  return <PagedList query={list} noun="movements" header={name ? <Txt v="heading">{name}</Txt> : undefined} empty={<EmptyState title="No movements yet" />}
    render={(m) => <ListItem title={productId ? humanize(m.type) : m.product?.name ?? 'Item'} sub={`${productId ? '' : `${humanize(m.type)} · `}${m.warehouseName ?? ''}${m.ref?.number ? ` · ${m.ref.number}` : ''}`} meta={dateTime(m.date)} value={`${m.qtyMilli > 0 ? '+' : ''}${qty(m.qtyMilli, m.product?.unit)}`} valueTone={m.qtyMilli > 0 ? color.positive : color.ink} badge={<Txt v="small" c={color.ink3}>{qty(m.balanceAfterMilli)} left</Txt>} />} />;
}
