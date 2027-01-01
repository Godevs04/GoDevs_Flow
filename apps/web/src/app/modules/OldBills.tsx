import clsx from 'clsx';
import { date, money } from '../../lib/format';
import { Badge, Button, Panel, Table, Td, Th, Tr } from '../../ui';

/** A bill or an advance from before the business started here (Settings, Moving in). */
export interface OldBill { id: string; kind: 'bill' | 'advance'; number: string; date: string; dueDate: string | null; amountMinor: number; paidMinor: number; balanceMinor: number }

/** Bills from the old program on the page of a customer or supplier: apart from our own, and settled by payments like them. */
export function OldBills({ rows, onPay }: { rows: OldBill[]; onPay?: (b: OldBill) => void }) {
  if (!rows.length) return null;
  return (
    <Panel flush title="From before your start" className="mb-4">
      <Table>
        <thead><tr><Th>Old bill</Th><Th className="hidden sm:table-cell">Date</Th><Th className="hidden sm:table-cell">Due</Th><Th align="right" className="hidden sm:table-cell">Open at the start</Th><Th align="right">Still open</Th>{onPay && <Th />}</tr></thead>
        <tbody>{rows.map((b) => {
          const late = b.kind === 'bill' && b.balanceMinor > 0 && b.dueDate && new Date(b.dueDate) < new Date();
          return (
            <Tr key={b.id}>
              <Td className="font-medium">{b.number} {b.kind === 'advance' && <Badge tone="violet">Advance</Badge>}<span className="block text-[12px] font-normal text-ink-3 sm:hidden">{date(b.date)}{b.dueDate && <span className={late ? 'font-medium text-danger' : undefined}> · due {date(b.dueDate)}</span>}</span></Td><Td className="hidden whitespace-nowrap text-ink-2 sm:table-cell">{date(b.date)}</Td>
              <Td className={clsx('hidden whitespace-nowrap sm:table-cell', late ? 'font-medium text-danger' : 'text-ink-2')}>{b.dueDate ? date(b.dueDate) : '—'}</Td>
              <Td align="right" className="hidden sm:table-cell">{money(b.amountMinor)}</Td><Td align="right" className={b.balanceMinor > 0 && b.kind === 'bill' ? 'font-semibold text-warning' : 'text-ink-3'}>{b.balanceMinor > 0 ? money(b.balanceMinor) : b.kind === 'advance' ? 'Used up' : 'Paid'}</Td>
              {onPay && <Td align="right">{b.kind === 'bill' && b.balanceMinor > 0 && <Button size="sm" variant="ghost" onClick={() => onPay(b)}>Receive</Button>}</Td>}
            </Tr>
          );
        })}</tbody>
      </Table>
      <p className="border-t border-line px-4 py-2.5 text-[12.5px] text-ink-3">A return or a discount on one of these bills changes its GST. Enter it in your old program, not here.</p>
    </Panel>
  );
}
