import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { tenantApi } from '../../../lib/api';
import { Button, Dialog, Field, Input, toast, type Tone } from '../../../ui';

export interface Party { customerId?: string; name: string; phone?: string; gstin?: string; address?: string; city?: string }
export interface Shipment {
  _id: string; number: string; branchId: string; date: string; consignor: Party; consignee: Party; origin: string; destination: string; packages: number; packaging?: string; description?: string;
  weightGrams: number; chargedWeightGrams: number; declaredValueMinor: number; invoiceRef?: string; ewayBillNo?: string; freightTerms: 'paid' | 'to_pay' | 'billed'; billToCustomerId?: string; billToName?: string;
  freightMinor: number; otherChargesMinor: number; status: string; tripId?: string; tripNumber?: string; expectedBy?: string;
  pod?: { receiverName: string; receiverPhone?: string; at: string; remarks?: string; recordedBy?: string; packagesReceived?: number }; failReason?: string; invoiceId?: string; invoiceNumber?: string;
  history: { status: string; at: string; by: string; note?: string }[];
}
export interface FleetVehicle { _id: string; registrationNo: string; type: string; make?: string; model?: string; capacityKg: number; ownership: string; ownerName?: string; odometerKm: number; fitnessExpiry?: string; insuranceExpiry?: string; permitExpiry?: string; status: string; currentTrip?: { _id: string; number: string; status: string; destination: string } | null }
export interface Driver { _id: string; name: string; phone?: string; licenseNo?: string; licenseExpiry?: string; employeeId?: string; bataPerDayMinor: number; status: string }
export interface TripExpense { expenseId: string; number: string; type: string; amountMinor: number; method: string; date: string; note?: string; status?: string }
export interface Trip {
  _id: string; number: string; branchId: string; vehicleId: string; vehicleNo: string; driverId: string; driverName: string; origin: string; destination: string; plannedStart?: string; startedAt?: string; completedAt?: string;
  startOdometerKm?: number; endOdometerKm?: number; status: 'planned' | 'dispatched' | 'completed' | 'cancelled'; shipmentIds: string[]; expenses: TripExpense[]; note?: string; history: { status: string; at: string; by: string; note?: string }[];
  load?: { n: number; delivered: number; weight: number; freight: number }; expenseMinor?: number;
}

export const SHIP_LABEL: Record<string, string> = { booked: 'Booked', picked_up: 'Picked up', in_transit: 'In transit', delivered: 'Delivered', failed: 'Delivery failed', returned: 'Returned', cancelled: 'Cancelled' };
export const SHIP_TONE: Record<string, Tone> = { booked: 'info', picked_up: 'violet', in_transit: 'brand', delivered: 'positive', failed: 'danger', returned: 'warning', cancelled: 'neutral' };
export const TERMS_LABEL: Record<string, string> = { paid: 'Paid', to_pay: 'To pay', billed: 'To be billed' };
export const TRIP_TONE: Record<string, Tone> = { planned: 'info', dispatched: 'brand', completed: 'positive', cancelled: 'neutral' };
export const kg = (grams?: number | null) => (grams == null ? '—' : `${(grams / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} kg`);
export const tonnes = (grams: number) => `${(grams / 1_000_000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} t`;

/** Proof of delivery: who received it, when, and how many packages. */
export function PodDialog({ shipment, onClose, onDone }: { shipment: Shipment; onClose: () => void; onDone?: () => void }) {
  const qc = useQueryClient();
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const [f, setF] = useState({ receiverName: shipment.consignee.name, receiverPhone: shipment.consignee.phone ?? '', at: now, packages: String(shipment.packages), remarks: '' });
  const [mode, setMode] = useState<'delivered' | 'failed'>('delivered');
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => tenantApi.post(`/logistics/shipments/${shipment._id}/status`, mode === 'delivered'
      ? { status: 'delivered', pod: { receiverName: f.receiverName, receiverPhone: f.receiverPhone || undefined, at: new Date(f.at).toISOString(), packagesReceived: Number(f.packages) || undefined, remarks: f.remarks || undefined } }
      : { status: 'failed', note: reason }),
    onSuccess: () => (toast.success(mode === 'delivered' ? `POD recorded for ${shipment.number}` : 'Failed delivery recorded'), qc.invalidateQueries({ queryKey: ['logistics'] }), onDone?.(), onClose()),
    onError: toast.error,
  });
  const short = mode === 'delivered' && Number(f.packages) < shipment.packages;
  return (
    <Dialog open onClose={onClose} title={`Delivery · ${shipment.number}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant={mode === 'delivered' ? 'primary' : 'danger'} loading={save.isPending} onClick={() => save.mutate()}>{mode === 'delivered' ? 'Record proof of delivery' : 'Record failed delivery'}</Button></>}>
      <div className="mb-3 flex rounded-[10px] bg-sunken p-0.5 text-[13px]" role="radiogroup" aria-label="Outcome">
        {(['delivered', 'failed'] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`h-8 flex-1 rounded-[8px] font-medium ${mode === m ? 'bg-solid text-brand shadow-sm' : 'text-ink-3'}`}>{m === 'delivered' ? 'Delivered' : 'Could not deliver'}</button>)}
      </div>
      {mode === 'delivered' ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Received by" className="col-span-2">{(p) => <Input {...p} value={f.receiverName} onChange={(e) => setF({ ...f, receiverName: e.target.value })} />}</Field>
          <Field label="Receiver phone" optional>{(p) => <Input {...p} inputMode="tel" value={f.receiverPhone} onChange={(e) => setF({ ...f, receiverPhone: e.target.value })} />}</Field>
          <Field label="Delivered at">{(p) => <Input {...p} type="datetime-local" max={now} value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} />}</Field>
          <Field label={`Packages received (of ${shipment.packages})`} error={short ? 'Short delivery — note it in remarks' : undefined}>{(p) => <Input {...p} inputMode="numeric" value={f.packages} onChange={(e) => setF({ ...f, packages: e.target.value.replace(/\D/g, '') })} />}</Field>
          <Field label="Remarks" optional>{(p) => <Input {...p} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} placeholder="Seal intact, signed copy collected" />}</Field>
        </div>
      ) : (
        <Field label="Reason">{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Consignee shop closed, address not found…" />}</Field>
      )}
    </Dialog>
  );
}
