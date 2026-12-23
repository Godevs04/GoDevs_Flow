import { router, Stack } from 'expo-router';
import { ScanLine } from 'lucide-react-native';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { Product } from '@/api/types';
import { useWords } from '@/features/home/Trade';
import { lookup, ProductItem } from '@/features/sales/ProductSearch';
import { IconButton } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { Scanner } from '@/ui/Scanner';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { color } from '@/ui/theme';

export default function Products() {
  const [q, setQ] = useState('');
  const w = useWords();
  const [scan, setScan] = useState(false);
  const list = useList<Product>('/products', { q: useDebounced(q.trim()) });
  const open = (id: string) => router.push({ pathname: '/products/[id]', params: { id } });
  return (
    <>
      <Stack.Screen options={{ title: w.items }} />
      <PagedList query={list} noun={w.items.toLowerCase()} render={(p) => <ProductItem p={p} onPress={() => open(p.id)} />}
        header={<SearchInput value={q} onChange={setQ} placeholder="Search name, SKU or barcode" end={<IconButton icon={ScanLine} label="Scan barcode" tint={color.brand} onPress={() => setScan(true)} />} />}
        empty={<EmptyState title="No product found" body="Check the spelling, or scan the barcode." />} />
      <Scanner open={scan} onClose={() => setScan(false)} onCode={async (c) => { const f = await lookup(c); open(f.product.id); return null; }} />
    </>
  );
}
