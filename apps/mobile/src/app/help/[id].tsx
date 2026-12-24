import { SUPPORT_LIMITS } from '@godevsflow/shared/support';
import { router, useLocalSearchParams } from 'expo-router';
import { FileText } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import { shareBytes } from '@/features/sales/share';
import { FilePicker, UnsentFiles, useSend, type Picked } from '@/features/support/files';
import { formErrors, isDone, kindOf, pollEvery, STATUS, useLive, useRefresh, useSupport, type ConversationDetail, type SupportFile, type SupportMessage } from '@/features/support/support';
import { dateTime } from '@/lib/format';
import { errorText } from '@/session/store';
import { Button, Notice, StatusBadge, Txt } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { ErrorState, Skeleton } from '@/ui/states';
import { color, radius, space, TOUCH } from '@/ui/theme';

export default function ConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const path = `/support/conversations/${id}`;
  const q = useApi<ConversationDetail>(path);
  const c = q.data;
  const front = useLive(q, pollEvery(c));
  const refresh = useRefresh();
  const support = useSupport().data;
  const last = c?.messages.at(-1)?.id;
  // It counts as read when it is on the screen, not when the app has loaded it behind another one.
  const unread = front && c?.unread;
  useEffect(() => { if (unread) void api.post(`${path}/read`).then(refresh, () => undefined); }, [unread, last, path, refresh]);
  const solve = useWrite(() => api.post(`${path}/resolve`));
  if (!c) return <Screen>{q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton rows={3} />}</Screen>;
  const done = isDone(c);
  return (
    <Screen refetch={q.refetch} end={last} footer={c.canWrite ? <Composer id={c.id} /> : undefined}>
      {q.isError ? <Notice tone="warning">Could not refresh. New answers may be missing.</Notice> : null}
      <View style={s.head}><Txt v="heading" accessibilityRole="header">{c.subject}</Txt><StatusBadge {...STATUS[c.status]} /><Txt v="small" c={color.ink3}>{[c.number, kindOf(c), c.createdBy, dateTime(c.createdAt)].join(' · ')}</Txt></View>
      <View accessibilityLiveRegion="polite" style={s.thread}>{c.messages.map((m) => <Message key={m.id} message={m} />)}</View>
      <UnsentFiles conversationId={c.id} />
      {done ? (
        <Notice action={!c.canWrite && support?.channels.includes('ticket') ? <Button kind="secondary" label="New request" onPress={() => router.push('/help/new')} /> : undefined}>
          {c.canWrite ? 'This is marked as solved. Write below if it is not: that opens it again.' : `This is closed. For more help, start a new request and mention ${c.number}.`}
        </Notice>
      ) : <Button kind="secondary" label={c.channel === 'chat' ? 'End chat' : 'It is solved'} loading={solve.isPending} onPress={() => solve.mutate(undefined)} />}
      {solve.isError ? <Notice tone="danger">{writeError(solve.error)}</Notice> : null}
    </Screen>
  );
}

const size = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

function Message({ message: m }: { message: SupportMessage }) {
  const [opening, setOpening] = useState<string | null>(null);
  const open = async (f: SupportFile) => {
    if (opening) return;
    setOpening(f.id);
    try { await shareBytes(await api.download(`/support/files/${f.id}`), f.name, f.mime); } catch (e) { toast(errorText(e), 'error'); } finally { setOpening(null); }
  };
  return (
    <View style={[s.message, m.from === 'customer' && s.ours]}>
      <Txt v="small" c={color.ink3}>{`${m.name} · ${dateTime(m.at)}`}</Txt>
      <Txt selectable>{m.body}</Txt>
      {m.files.map((f) => (
        <Pressable key={f.id} accessibilityRole="button" accessibilityLabel={`Open ${f.name}`} accessibilityState={{ busy: opening === f.id }} onPress={() => void open(f)} style={({ pressed }) => [s.file, pressed && s.pressed]}>
          <FileText size={18} color={color.ink3} /><Txt v="small" numberOfLines={1} style={s.name}>{f.name}</Txt><Txt v="small" c={color.ink3}>{opening === f.id ? 'Opening…' : size(f.sizeBytes)}</Txt>
        </Pressable>
      ))}
    </View>
  );
}

function Composer({ id }: { id: string }) {
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<Picked[]>([]);
  const { send, error, busy } = useSend<SupportMessage>(`/support/conversations/${id}/messages`, (m) => ({ conversationId: id, messageId: m.id }), () => { setBody(''); setFiles([]); });
  const { fields, other } = formErrors(error, ['body']);
  return (
    <View style={s.composer}>
      {other ? <Notice tone="danger">{other}</Notice> : null}
      <TextInput label="Write a message" value={body} onChangeText={setBody} maxLength={SUPPORT_LIMITS.message} error={fields.body} editable={!busy} multiline style={s.input} />
      <FilePicker files={files} onChange={setFiles}><Button label="Send" loading={busy} disabled={!body.trim()} onPress={() => void send({ body }, files)} style={s.send} /></FilePicker>
    </View>
  );
}

const s = StyleSheet.create({
  head: { gap: space.sm }, thread: { gap: space.md }, pressed: { opacity: 0.65 }, name: { flexShrink: 1 }, composer: { gap: space.sm }, input: { minHeight: 44, maxHeight: 130 }, send: { flexGrow: 1 },
  message: { maxWidth: '88%', alignSelf: 'flex-start', gap: space.xs, padding: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface },
  ours: { alignSelf: 'flex-end', backgroundColor: color.brandSoft, borderColor: color.brandSoft },
  file: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: color.lineStrong, backgroundColor: color.surface },
});
