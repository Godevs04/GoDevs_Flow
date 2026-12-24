import type { CustomFieldDef } from '@godevsflow/shared/customization';
import { INDIAN_STATES } from '@godevsflow/shared/billing';
import { useState } from 'react';
import { api, ApiError } from '@/api/client';
import { useWrite, writeError } from '@/api/hooks';
import type { Supplier } from '@/api/types';
import { CustomFields, useSupplierFields } from '@/features/items/CustomFields';
import { changesOf, customBody } from '@/features/items/form';
import { Button, Notice } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { BottomSheet, toast } from '@/ui/sheet';
import { Skeleton } from '@/ui/states';

interface Form { name: string; phone: string; email: string; gstin: string; days: string; line1: string; city: string; state: string; postalCode: string; notes: string; custom: Record<string, unknown> }
const formOf = (s?: Supplier): Form => ({
  name: s?.name ?? '', phone: s?.phone ?? '', email: s?.email ?? '', gstin: s?.gstin ?? '', days: s?.paymentTermsDays ? String(s.paymentTermsDays) : '', line1: s?.address?.line1 ?? '', city: s?.address?.city ?? '', state: s?.address?.state ?? '', postalCode: s?.address?.postalCode ?? '', notes: s?.notes ?? '', custom: { ...s?.custom },
});
const bodyOf = (f: Form, defs: CustomFieldDef[]) => ({
  name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim(), gstin: f.gstin.trim().toUpperCase(), paymentTermsDays: Number(f.days.trim() || 0), notes: f.notes.trim(),
  address: { line1: f.line1.trim(), city: f.city.trim(), state: f.state, postalCode: f.postalCode.trim() }, custom: customBody(defs, f.custom),
});

/** Adds a supplier, or changes one. The same details as on the website. */
export function SupplierForm({ supplier, onClose, onSaved }: { supplier?: Supplier; onClose: () => void; onSaved?: (s: Supplier) => void }) {
  const fields = useSupplierFields();
  if (fields.isPending) return <BottomSheet open title={supplier ? 'Edit supplier' : 'New supplier'} onClose={onClose}><Skeleton rows={3} /></BottomSheet>;
  return <Sheet supplier={supplier} defs={fields.data?.fields ?? []} onClose={onClose} onSaved={onSaved} />;
}

function Sheet({ supplier, defs, onClose, onSaved }: { supplier?: Supplier; defs: CustomFieldDef[]; onClose: () => void; onSaved?: (s: Supplier) => void }) {
  // The supplier as it was opened. A refresh in the background must not change what counts as an edit.
  const [was] = useState(supplier);
  const [f, setF] = useState(() => formOf(supplier));
  const save = useWrite((b: object) => (was ? api.patch<Supplier>(`/suppliers/${was.id}`, b) : api.post<Supplier>('/suppliers', b)), (s) => { toast(`${s.name} ${was ? 'saved' : 'added'}`); onClose(); onSaved?.(s); });
  const set = (x: Partial<Form>) => { setF((v) => ({ ...v, ...x })); if (save.isError) save.reset(); };
  const body = bodyOf(f, defs);
  const send = was ? changesOf(bodyOf(formOf(was), defs), body) : body;
  const errors = save.error instanceof ApiError ? save.error.details?.fields ?? {} : {};
  const badDays = !/^\d*$/.test(f.days.trim()) || body.paymentTermsDays > 365;
  return (
    <BottomSheet open title={was ? `Edit ${was.name}` : 'New supplier'} onClose={onClose} footer={<Button label="Save supplier" disabled={body.name.length < 2 || badDays || !Object.keys(send).length} loading={save.isPending} onPress={() => save.mutate(send)} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <TextInput label="Business name" value={f.name} onChangeText={(name) => set({ name })} maxLength={120} autoCapitalize="words" error={errors.name} />
      <TextInput label="Phone (optional)" value={f.phone} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" maxLength={20} error={errors.phone} />
      <TextInput label="Email (optional)" value={f.email} onChangeText={(email) => set({ email })} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} error={errors.email} />
      <TextInput label="GSTIN (optional)" hint="15 characters. The state is read from it" value={f.gstin} onChangeText={(gstin) => set({ gstin })} autoCapitalize="characters" autoCorrect={false} maxLength={15} error={errors.gstin} />
      <TextInput label="Payment terms in days (optional)" hint="Left empty, bills are due on receipt" value={f.days} onChangeText={(days) => set({ days })} keyboardType="number-pad" maxLength={3} error={errors.paymentTermsDays ?? (badDays ? 'Whole days, up to 365' : undefined)} />
      <TextInput label="Address (optional)" value={f.line1} onChangeText={(line1) => set({ line1 })} maxLength={160} error={errors['address.line1']} />
      <TextInput label="City (optional)" value={f.city} onChangeText={(city) => set({ city })} maxLength={80} error={errors['address.city']} />
      <SelectField label="State (optional)" hint="Used when there is no GSTIN" value={f.state} onChange={(state) => set({ state })} options={[{ value: '', label: 'Not given' }, ...INDIAN_STATES.map((x) => ({ value: x.name, label: x.name }))]} error={errors['address.state']} />
      <TextInput label="PIN code (optional)" value={f.postalCode} onChangeText={(postalCode) => set({ postalCode })} keyboardType="number-pad" maxLength={6} error={errors['address.postalCode']} />
      <TextInput label="Notes (optional)" hint="Delivery days, contact person" value={f.notes} onChangeText={(notes) => set({ notes })} maxLength={1000} multiline error={errors.notes} />
      <CustomFields defs={defs} value={f.custom} onChange={(custom) => set({ custom })} errors={errors} />
    </BottomSheet>
  );
}
