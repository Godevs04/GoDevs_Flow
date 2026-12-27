import { useRef, useState } from 'react';
import { api, ApiError } from '@/api/client';
import { useApi, useWrite } from '@/api/hooks';
import { date } from '@/lib/format';
import { signOutDeleted } from '@/session/store';
import { Button, Notice, Txt } from '@/ui/base';
import { PasswordInput, TextInput, type InputRef } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { ErrorState, Skeleton } from '@/ui/states';
import { color } from '@/ui/theme';

interface Info { isOwner: boolean; organizationName: string; closureDays: number; closure: { reference: string; dueAt: string } | null }

const message = (e: unknown) => (e instanceof ApiError && e.uncertain ? 'No reply from the server. Check your connection and try again.' : e instanceof Error ? e.message : 'Something went wrong');

export default function DeleteAccount() {
  const info = useApi<Info>('/account/deletion');
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const confirm = useRef<InputRef>(null);
  const remove = useWrite(() => api.post<{ reference: string }>('/account/deletion', { password, confirm: typed.trim() }), (r) => void signOutDeleted(`Your account is deleted. Reference ${r.reference}.`));
  const close = useWrite(() => api.post('/account/business-closure', { password, businessName: typed }), () => { setPassword(''); setTyped(''); });
  const keep = useWrite(() => api.post('/account/business-closure/cancel'), () => toast('The business will be kept'));
  if (info.isError) return <Screen><ErrorState error={info.error} onRetry={() => void info.refetch()} /></Screen>;
  if (!info.data) return <Screen><Skeleton /></Screen>;
  const { isOwner, organizationName: org, closureDays, closure } = info.data;

  if (isOwner && closure) {
    return (
      <Screen footer={<Button kind="secondary" label="Keep the business" loading={keep.isPending} onPress={() => keep.mutate(undefined)} />}>
        {keep.isError ? <Notice tone="danger">{message(keep.error)}</Notice> : null}
        <Txt v="heading" accessibilityRole="header">{org} will be erased after {date(closure.dueAt)}</Txt>
        <Txt c={color.ink2}>Until then everything works, and you can change your mind here. Reference {closure.reference}.</Txt>
      </Screen>
    );
  }
  const act = isOwner ? close : remove;
  const ready = !!password && (isOwner ? typed.trim() === org.trim() : typed.trim() === 'DELETE');
  return (
    <Screen footer={<Button kind="danger" label={isOwner ? 'Close this business' : 'Delete my account'} disabled={!ready} loading={act.isPending} onPress={() => act.mutate(undefined)} />}>
      {act.isError ? <Notice tone="danger">{message(act.error)}</Notice> : null}
      <Txt v="heading" accessibilityRole="header">{isOwner ? `Close ${org}` : `Delete your account in ${org}`}</Txt>
      <Txt c={color.ink2}>
        {isOwner
          ? `You own this business, so deleting your account closes it for everyone. All its records and every staff login are erased after ${closureDays} days. You can change your mind until then. Export any records you must keep by law first.`
          : 'Your name, email, phone number, password, roles, alerts and sign-in history are erased now. This cannot be undone.'}
      </Txt>
      {isOwner ? null : <Txt c={color.ink2}>Bills and other records you made stay with the business and may show your name. So does your staff file, if it keeps one.</Txt>}
      <PasswordInput label="Password" value={password} onChangeText={setPassword} returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => confirm.current?.focus()} />
      <TextInput ref={confirm} label={isOwner ? `Type the business name: ${org}` : 'Type DELETE to confirm'} value={typed} onChangeText={setTyped} autoCapitalize={isOwner ? 'none' : 'characters'} autoCorrect={false} />
    </Screen>
  );
}
