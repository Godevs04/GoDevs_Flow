import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, TextLink, Txt } from '@/ui/base';
import { BottomSheet, toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';
import { CALL, momentAt, useLive, type Call, type Support, zone } from './support';

const isPlanned = (c: Call) => c.status === 'requested' || c.status === 'confirmed';
const FEW = 3;

export function Calls({ support }: { support: Support }) {
  const q = useApi<{ items: Call[] }>('/support/calls');
  useLive(q, 60_000);
  const [all, setAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const items = q.data?.items ?? [];
  const open = items.find((c) => c.id === openId);
  if (!items.length && !q.isError) return null;
  // The server lists the latest time first. What is still to come matters most.
  const sorted = [...items.filter(isPlanned).reverse(), ...items.filter((c) => !isPlanned(c))];
  return (
    <Panel title="Calls" action={items.length > FEW ? <TextLink label={all ? 'Show fewer' : 'Show all'} onPress={() => setAll(!all)} /> : undefined}>
      {sorted.slice(0, all ? undefined : FEW).map((c, i) => (
        <ListItem key={c.id} first={!i} title={momentAt(c.startsAt, support.timezone)} sub={c.cancelReason ? `Support: ${c.cancelReason}` : c.topic} meta={c.own ? null : c.askedBy} badge={<StatusBadge {...CALL[c.status]} />} chevron onPress={() => setOpenId(c.id)} />
      ))}
      {q.isError ? <Txt v="small" c={color.ink3} style={s.none}>{items.length ? 'Could not refresh. The state of a call may have changed.' : 'The calls did not load.'}</Txt> : null}
      {open ? <CallSheet call={open} timezone={support.timezone} onClose={() => setOpenId(null)} /> : null}
    </Panel>
  );
}

function CallSheet({ call: c, timezone, onClose }: { call: Call; timezone: string; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const cancel = useWrite(() => api.post(`/support/calls/${c.id}/cancel`), () => { toast('Call cancelled'); onClose(); });
  return (
    <BottomSheet open title={sure ? 'Cancel this call?' : 'Call with support'} onClose={onClose}
      footer={!isPlanned(c) ? undefined : sure ? (
        <View style={s.actions}><Button kind="secondary" label="Keep it" disabled={cancel.isPending} onPress={() => setSure(false)} style={s.flex} /><Button kind="danger" label="Cancel call" loading={cancel.isPending} onPress={() => cancel.mutate(undefined)} style={s.flex} /></View>
      ) : <Button kind="secondary" label="Cancel this call" onPress={() => setSure(true)} />}>
      {cancel.isError ? <Notice tone="danger">{writeError(cancel.error)}</Notice> : null}
      <View>
        <Field label={`Time (${zone(timezone)})`} value={momentAt(c.startsAt, timezone)} strong />
        <Field label="State" value={<StatusBadge {...CALL[c.status]} />} />
        {c.cancelReason ? <Field label="Support says" value={c.cancelReason} /> : null}
        <Field label="Topic" value={c.topic} />
        {c.phone ? <Field label="Phone number" value={c.phone} /> : null}
        {c.own ? null : <Field label="Asked by" value={c.askedBy} />}
      </View>
    </BottomSheet>
  );
}
const s = StyleSheet.create({ none: { padding: space.lg }, actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 } });
