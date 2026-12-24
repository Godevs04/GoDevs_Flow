import { SUPPORT_CATEGORIES, SUPPORT_LIMITS, SUPPORT_PRIORITIES, type SupportCategory, type SupportPriority } from '@godevsflow/shared/support';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FilePicker, useSend, type Picked } from '@/features/support/files';
import { formErrors, type Conversation } from '@/features/support/support';
import { useCan } from '@/session/store';
import { Button, Notice, Txt } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { color } from '@/ui/theme';

const options = (words: Record<string, string>) => Object.entries(words).map(([value, label]) => ({ value, label }));

export default function NewRequest() {
  const can = useCan();
  // What was already typed for a chat that turned out to be closed.
  const { message = '' } = useLocalSearchParams<{ message?: string }>();
  const [f, setF] = useState({ subject: '', category: 'problem' as SupportCategory, urgency: 'normal' as SupportPriority, message });
  const [files, setFiles] = useState<Picked[]>([]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const { send, error, busy } = useSend<Conversation>('/support/conversations', (c) => ({ conversationId: c.id }), (c) => router.replace({ pathname: '/help/[id]', params: { id: c.id } }));
  const { fields, other } = formErrors(error, ['subject', 'message']);
  return (
    <Screen footer={<Button label="Send" loading={busy} disabled={f.subject.trim().length < 3 || !f.message.trim()} onPress={() => void send({ channel: 'ticket', ...f }, files)} />}>
      {other ? <Notice tone="danger">{other}</Notice> : null}
      <TextInput label="Subject" value={f.subject} onChangeText={set('subject')} maxLength={SUPPORT_LIMITS.subject} error={fields.subject} placeholder="e.g. GST report does not match" />
      {/* Next to the subject, where the keyboard leaves it in view. */}
      <TextInput label="Message" value={f.message} onChangeText={set('message')} maxLength={SUPPORT_LIMITS.message} error={fields.message} hint="Say what you did, what happened, and what you expected. Never write a password here." multiline style={{ minHeight: 140 }} />
      <SelectField label="What is it about" value={f.category} options={options(SUPPORT_CATEGORIES)} onChange={set('category')} />
      <SelectField label="How urgent is it for you" value={f.urgency} options={options(SUPPORT_PRIORITIES)} onChange={set('urgency')} hint="It helps us to sort. It is not a promise of a time." />
      <FilePicker files={files} onChange={setFiles} />
      {can('core.support.view') ? <Txt v="small" c={color.ink3}>Support cannot see your records. If they ask to look at something, the owner can allow it for a few hours on the web, under Support access.</Txt> : null}
    </Screen>
  );
}
