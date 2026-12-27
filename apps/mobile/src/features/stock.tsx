import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { Product, StockPage } from '@/api/types';
import { ProductSearch, type Found, type Many } from '@/features/sales/ProductSearch';
import { BatchField } from '@/features/batches';
import { toMilli } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, Panel, TextLink, Txt } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { BottomSheet } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

export const useWarehouses = () => useApi<StockPage>('/stock', { limit: 1 }, { enabled: useCan()('inventory.stock.view') }).data?.warehouses ?? [];
/** Where the server takes a sale's stock from: the branch's store. Unknown when the branch has several stores, or the user may not see locations. */
export function useSellingLocation() {
  const branchId = useSession((s) => s.branchId);
  const here = useWarehouses().filter((w) => w.branchId === branchId);
  const stores = here.filter((w) => w.type === 'store');
  return stores.length === 1 ? stores[0] : here.length === 1 ? here[0] : undefined;
}
export interface StockLine { product: Product; text: string; batchId?: string }
export const lineMilli = (l: StockLine) => toMilli(l.text);

/** Still missing before the lines can be sent. */
export const lineGap = (l: StockLine, batches: Batches) => !lineMilli(l) || (batches === 'choose' && l.product.tracking === 'batch' && !l.batchId);
/** `first`: the server takes the batch that expires first. `choose`: the person says which one. */
export type Batches = 'first' | 'choose';

/** Items with quantities, for transfers and adjustments. Units with their own number need choices this form does not offer, unless `serials` says that comes later. */
export function StockLines({ lines, onChange, batches, warehouseId = '', serials }: { lines: StockLine[]; onChange: (l: StockLine[]) => void; batches: Batches; warehouseId?: string; serials?: boolean }) {
  const [adding, setAdding] = useState(false);
  const add = ({ product: p, unitId }: Found) => {
    // A scanned case counts as the units in it.
    const size = p.packs?.find((x) => x.id === unitId)?.sizeMilli ?? 1000;
    if (p.tracking === 'serial' && !serials) return `${p.name} is tracked by ${p.tracking}. Use the web for this item.`;
    if (!p.trackInventory) return `${p.name} is not a stock item.`;
    if (!lines.some((l) => l.product.id === p.id)) onChange([...lines, { product: p, text: String(size / 1000) }]);
    setAdding(false);
    return null;
  };
  const many: Many = {
    start: Object.fromEntries(lines.map((l) => [l.product.id, lineMilli(l) ?? 0])), action: 'Use these sizes',
    onDone: (picks) => {
      let next = [...lines];
      for (const { product, qtyMilli } of picks) {
        const at = next.find((l) => l.product.id === product.id);
        if (at) next = qtyMilli ? next.map((l) => (l === at ? { ...l, text: String(qtyMilli / 1000) } : l)) : next.filter((l) => l !== at);
        else if (qtyMilli) next.push({ product, text: String(qtyMilli / 1000) });
      }
      onChange(next);
      setAdding(false);
    },
  };
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <View style={s.gap}>
      {lines.length ? (
        <Panel title="Items"><View style={s.form}>
          {lines.map((l, i) => (
            <View key={l.product.id} style={s.line}>
              <TextInput label={l.product.name} hint={`In ${l.product.unit}`} value={l.text} keyboardType="decimal-pad" onChangeText={(text) => onChange(lines.map((x, j) => (j === i ? { ...x, text } : x)))} error={lineMilli(l) ? undefined : 'Enter a quantity above zero'} />
              {batches === 'choose' && l.product.tracking === 'batch' ? <BatchField productId={l.product.id} warehouseId={warehouseId} value={l.batchId ?? ''} onChange={(batchId) => onChange(lines.map((x, j) => (j === i ? { ...x, batchId } : x)))} /> : null}
              <TextLink label="Remove" onPress={() => onChange(lines.filter((_, j) => j !== i))} />
            </View>
          ))}
        </View></Panel>
      ) : null}
      <Button kind="secondary" label={lines.length ? 'Add another item' : 'Add an item'} onPress={() => { setProblem(null); setAdding(true); }} />
      <BottomSheet open={adding} title="Add an item" onClose={() => setAdding(false)} scroll={false}>
        {problem ? <Txt v="small" c={color.danger} style={s.problem}>{problem}</Txt> : null}
        <ProductSearch many={many} onPick={(f) => { const p = add(f); setProblem(p); return p; }} />
      </BottomSheet>
    </View>
  );
}
const s = StyleSheet.create({ gap: { gap: space.lg }, form: { padding: space.lg, gap: space.lg }, line: { gap: space.xs }, problem: { padding: space.lg, paddingBottom: 0 } });
