/**
 * API shapes of logistics records. The tables flatten the parties, proof of delivery, dispatch override
 * and bata into columns; the web app reads them as nested objects (`consignor`, `consignee`, `pod`,
 * `dispatchOverride`, `bata`), as it did before. Child tables come back under their old names
 * (`history`, `expenses`), and a trip's `shipmentIds` are the shipments that point at it.
 */

type Event = { status: string; at: Date; by: string | null; note: string | null };
const event = (e: Event) => ({ status: e.status, at: e.at, by: e.by, note: e.note });

export interface ShipmentRow {
  consignorCustomerId: string; consignorName: string; consignorPhone: string | null; consignorGstin: string | null; consignorAddress: string | null; consignorCity: string | null;
  consigneeCustomerId: string; consigneeName: string; consigneePhone: string | null; consigneeGstin: string | null; consigneeAddress: string | null; consigneeCity: string | null;
  podReceiverName: string | null; podReceiverPhone: string | null; podAt: Date | null; podRemarks: string | null; podRecordedBy: string | null; podPackagesReceived: number | null;
  history?: Event[];
}

export function shipmentView<T extends ShipmentRow>(s: T) {
  const {
    consignorCustomerId, consignorName, consignorPhone, consignorGstin, consignorAddress, consignorCity,
    consigneeCustomerId, consigneeName, consigneePhone, consigneeGstin, consigneeAddress, consigneeCity,
    podReceiverName, podReceiverPhone, podAt, podRemarks, podRecordedBy, podPackagesReceived, history, ...rest
  } = s;
  return {
    ...rest,
    consignor: { customerId: consignorCustomerId, name: consignorName, phone: consignorPhone, gstin: consignorGstin, address: consignorAddress, city: consignorCity },
    consignee: { customerId: consigneeCustomerId, name: consigneeName, phone: consigneePhone, gstin: consigneeGstin, address: consigneeAddress, city: consigneeCity },
    pod: podReceiverName ? { receiverName: podReceiverName, receiverPhone: podReceiverPhone, at: podAt, remarks: podRemarks, recordedBy: podRecordedBy, packagesReceived: podPackagesReceived } : null,
    ...(history ? { history: history.map(event) } : {}),
  };
}

export type TripExpenseRow = { expenseId: string; number: string; type: string; amountMinor: number; method: string; date: Date; note: string | null; key: string | null };

export interface TripRow {
  overrideBy: string | null; overrideAt: Date | null; overrideReason: string | null; overrideIssues: string[];
  bataDays: number | null; bataRatePerDayMinor: number | null; bataAmountMinor: number | null; bataExpenseId: string | null;
  history?: Event[];
  expenses?: TripExpenseRow[];
  shipments?: { id: string }[];
}

export const tripExpenseView = (e: TripExpenseRow) => ({ expenseId: e.expenseId, number: e.number, type: e.type, amountMinor: e.amountMinor, method: e.method, date: e.date, note: e.note, key: e.key });

export function tripView<T extends TripRow>(t: T) {
  const { overrideBy, overrideAt, overrideReason, overrideIssues, bataDays, bataRatePerDayMinor, bataAmountMinor, bataExpenseId, history, expenses, shipments, ...rest } = t;
  return {
    ...rest,
    shipmentIds: (shipments ?? []).map((s) => s.id),
    dispatchOverride: overrideAt ? { by: overrideBy, at: overrideAt, reason: overrideReason, issues: overrideIssues } : null,
    bata: bataAmountMinor != null ? { days: bataDays, ratePerDayMinor: bataRatePerDayMinor, amountMinor: bataAmountMinor, expenseId: bataExpenseId } : null,
    history: (history ?? []).map(event),
    expenses: (expenses ?? []).map(tripExpenseView),
  };
}

/** What every trip read includes, so tripView has its children. */
export const TRIP_INCLUDE = {
  history: { orderBy: [{ at: 'asc' as const }, { id: 'asc' as const }] },
  expenses: { orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }] },
  shipments: { select: { id: true }, orderBy: { number: 'asc' as const } },
};

export const SHIPMENT_INCLUDE = { history: { orderBy: [{ at: 'asc' as const }, { id: 'asc' as const }] } };
