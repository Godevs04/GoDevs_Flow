import { zodResolver } from '@hookform/resolvers/zod';
import { router, useLocalSearchParams } from 'expo-router';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api } from '@/api/client';
import { useWrite, writeError } from '@/api/hooks';
import type { Customer } from '@/api/types';
import { useCart } from '@/features/sales/cart';
import { useCan } from '@/session/store';
import { Button, Notice } from '@/ui/base';
import { applyFieldErrors, FormInput } from '@/ui/form';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { PermissionDeniedState } from '@/ui/states';

const schema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(120),
  phone: z.string().trim().regex(/^$|^[+\d][\d\s-]{6,15}$/, 'Enter a valid phone number'),
  email: z.union([z.literal(''), z.string().trim().email('Enter a valid email')]),
  gstin: z.string().trim(),
});
type Form = z.infer<typeof schema>;
export default function NewCustomer() {
  const { forSale } = useLocalSearchParams<{ forSale?: string }>();
  const can = useCan();
  const { control, handleSubmit, setError } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { name: '', phone: '', email: '', gstin: '' } });
  const save = useWrite((v: Form) => api.post<Customer>('/customers', v), (c) => {
    toast(`${c.name} added`);
    if (forSale) { useCart.setState({ customer: { id: c.id, name: c.name, phone: c.phone } }); router.back(); } else router.replace({ pathname: '/customers/[id]', params: { id: c.id } });
  });
  if (!can('crm.customer.create')) return <Screen><PermissionDeniedState /></Screen>;
  const submit = handleSubmit((v) => save.mutate(v, { onError: (e) => applyFieldErrors(e, setError, ['name', 'phone', 'email', 'gstin']) }));
  return (
    <Screen footer={<Button label="Save customer" loading={save.isPending} onPress={() => void submit()} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <FormInput control={control} name="name" label="Name" autoComplete="name" autoCapitalize="words" />
      <FormInput control={control} name="phone" label="Phone (optional)" keyboardType="phone-pad" />
      <FormInput control={control} name="email" label="Email (optional)" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
      <FormInput control={control} name="gstin" label="GSTIN (optional)" autoCapitalize="characters" autoCorrect={false} maxLength={15} />
    </Screen>
  );
}
