import { useState } from 'react';
import { ClassSheet, percent, useDealerClasses, type DealerClass } from '@/features/dealers';
import { money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, Panel } from '@/ui/base';
import { QueryScreen, Screen } from '@/ui/screen';
import { EmptyState, PermissionDeniedState } from '@/ui/states';

/** Common terms for a group of dealers. What stands on the customer itself always goes before the class. */
export default function Dealers() {
  const can = useCan();
  const view = can('wholesale.dealer.view'), manage = can('wholesale.dealer.manage');
  const q = useDealerClasses(view);
  const [open, setOpen] = useState<DealerClass | 'new' | null>(null);
  if (!view) return <Screen><PermissionDeniedState /></Screen>;
  return (
    <>
      <QueryScreen query={q} footer={manage ? () => <Button label="New class" onPress={() => setOpen('new')} /> : undefined}>
        {({ items }) => (items.length ? <Panel>{items.map((c, i) => <ListItem key={c.id} first={!i} title={c.name} sub={`${c.customerCount} ${c.customerCount === 1 ? 'dealer' : 'dealers'}${c.creditDays == null ? '' : `, ${c.creditDays} days credit`}`} meta={c.creditLimitMinor ? `Credit up to ${money(c.creditLimitMinor)}` : null} value={c.discountRate ? percent(c.discountRate) : undefined} chevron onPress={() => setOpen(c)} />)}</Panel>
          : <EmptyState title="No classes yet" body="For example Gold, Silver and New. A dealer without a class has only the terms on the customer." />)}
      </QueryScreen>
      {open ? <ClassSheet c={open === 'new' ? null : open} manage={manage} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
