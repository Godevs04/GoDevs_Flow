import { SUPPORT_LIMITS } from '@godevsflow/shared/support';
import { router } from 'expo-router';
import { MessageCircle } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { useApi, usePostOnce } from '@/api/hooks';
import type { Page } from '@/api/types';
import { formErrors, momentAt, useSupport, zone, type Conversation } from '@/features/support/support';
import { Button, Notice, Txt } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color } from '@/ui/theme';

/** Starts a chat, or goes on with the one that is running: a person has one at a time. */
export default function Chat() {
  const support = useSupport();
  const running = useApi<Page<Conversation>>('/support/conversations', { channel: 'chat', state: 'open', own: '1', limit: 1 });
  const [message, setMessage] = useState('');
  const left = useRef(false);
  const go = useCallback((id: string) => {
    if (left.current) return;
    left.current = true;
    router.replace({ pathname: '/help/[id]', params: { id } });
  }, []);
  const start = usePostOnce<Conversation>('/support/conversations', (c) => go(c.id));
  // While it loads again, the last result may name a chat that has ended.
  const found = running.isFetching ? undefined : running.data?.items[0]?.id;
  useEffect(() => { if (found) go(found); }, [found, go]);
  const failed = [support, running].find((q) => q.isError && !q.data);
  if (failed) return <Screen><ErrorState error={failed.error} onRetry={() => void failed.refetch()} /></Screen>;
  if (!support.data || !running.data || found) return <Screen><Skeleton rows={2} /></Screen>;
  const s = support.data;
  const on = s.channels.includes('chat');
  if (!on || !s.openNow) {
    const ticket = s.channels.includes('ticket');
    const opens = on && s.opensAt ? `It opens ${momentAt(s.opensAt, s.timezone)} (${zone(s.timezone)}).` : '';
    return (
      <Screen>
        <EmptyState icon={MessageCircle} title={on ? 'Chat is closed now' : 'Chat is not available'} body={[opens, ticket ? 'You can write a request now.' : ''].filter(Boolean).join(' ')}
          action={ticket ? { label: 'Write a request', onPress: () => router.replace({ pathname: '/help/new', params: message.trim() ? { message } : {} }) } : undefined} />
      </Screen>
    );
  }
  const { fields, other } = formErrors(start.error, ['message']);
  const send = () => start.mutate({ channel: 'chat', message }, { onError: (e) => { const id = e instanceof ApiError ? e.details?.conversationId : undefined; if (typeof id === 'string') go(id); } });
  return (
    <Screen footer={<Button label="Start chat" loading={start.isPending} disabled={!message.trim()} onPress={send} />}>
      {other ? <Notice tone="danger">{other}</Notice> : null}
      <Txt c={color.ink2}>Somebody of the team answers here. You can close this and come back.</Txt>
      <TextInput label="How can we help?" value={message} onChangeText={setMessage} maxLength={SUPPORT_LIMITS.message} error={fields.message} hint="Never write a password here." multiline style={{ minHeight: 120 }} />
    </Screen>
  );
}
