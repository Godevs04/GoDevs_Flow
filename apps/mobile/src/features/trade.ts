/** What the business decided for its trade. The server checks every rule again. */
import { experienceFor, readTradeConfig, type TradeConfig } from '@godevsflow/shared/industry';
import { useApi } from '@/api/hooks';
import type { BatchStatus, Hold, Product } from '@/api/types';
import { useCan, useSession } from '@/session/store';
import type { Tone } from '@/ui/theme';

/** The safe start is used until the settings are known. */
export function useTradeRules(): TradeConfig {
  const { data } = useApi<unknown>('/settings/trade');
  return readTradeConfig(data);
}
export const useNewItem = () => experienceFor(useSession((s) => s.session?.organization.industry))?.newItem;

/** Rules for goods that come back. */
export function useReturnRules() {
  const { returns } = useTradeRules();
  const details = useNewItem()?.details;
  const above = useCan()('pos.return.approve');
  return {
    ...returns,
    /** Each item gets its own state. Otherwise one switch counts for all. */
    each: returns.inspect || !!details,
    allows: (method: string) => above || method === 'adjust_balance' || (returns.methods as string[]).includes(method),
  };
}

/** A style is the heading of its sizes and colours. */
export const isDesign = (p: Pick<Product, 'id' | 'variantGroupId'>) => p.variantGroupId === p.id;
/** A style is not sold itself, unless a shop keeps stock on it. */
export const needsSize = (p: Product) => isDesign(p) && (!!p.variantCount || (p.stockMilli ?? 0) <= 0);

export const BATCH_STATUS: Record<BatchStatus, { label: string; tone: Tone }> = { active: { label: 'On sale', tone: 'positive' }, quarantined: { label: 'Kept back', tone: 'warning' }, recalled: { label: 'Recalled', tone: 'danger' } };
export const HOLD_STATUS: Record<Hold['status'], { label: string; tone: Tone }> = { open: { label: 'Kept back', tone: 'warning' }, released: { label: 'Back on sale', tone: 'positive' }, written_off: { label: 'Written off', tone: 'danger' }, returned_to_supplier: { label: 'Sent back', tone: 'info' } };
