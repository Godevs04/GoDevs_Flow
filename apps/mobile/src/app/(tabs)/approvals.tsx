import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { errorText } from '@/session/store';
import { useList, useWrite } from '@/api/hooks';
import type { ApprovalPage, ApprovalTask } from '@/api/types';
import { ago, dateTime, humanize, money, qty } from '@/lib/format';
import { mobileHref } from '@/lib/links';
import { useSession } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { FilterChips, TextInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { BottomSheet, toast } from '@/ui/sheet';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';
import { color, space } from '@/ui/theme';

const BOXES = [{ value: 'mine', label: 'To decide' }, { value: 'tasks', label: 'Tasks' }, { value: 'requested', label: 'My requests' }, { value: 'decided', label: 'Decided' }] as const;
type Box = (typeof BOXES)[number]['value'];
const EMPTY: Record<Box, [string, string]> = {
  mine: ['Nothing to decide', 'Requests that need your approval will show here.'], tasks: ['No tasks', 'Tasks assigned to you by a workflow will show here.'],
  requested: ['No requests', 'Approvals you asked for will show here.'], decided: ['No decisions yet', 'Requests you have decided will show here.'],
};

export default function Approvals() {
  const params = useLocalSearchParams<{ box?: string }>();
  const [chosen, setBox] = useState<Box | null>(null);
  const box = chosen ?? (params.box === 'tasks' ? 'tasks' : 'mine');
  const list = useList<ApprovalTask, ApprovalPage>('/approvals', { box });
  const [open, setOpen] = useState<ApprovalTask | null>(null);
  return (
    <>
      <PagedList
        query={list} noun={box === 'tasks' ? 'tasks' : 'requests'}
        header={<FilterChips label="Show" value={box} options={[...BOXES]} onChange={setBox} />}
        empty={<EmptyState title={EMPTY[box][0]} body={EMPTY[box][1]} />}
        render={(t) => <ListItem title={t.summary} sub={t.workflowName} meta={`${t.requestedByName ?? 'System'} · ${ago(t.createdAt)}`} badge={<StatusBadge {...statusBadge(t.status)} />} onPress={() => setOpen(t)} />}
      />
      {open ? <Detail key={open.id} t={open} onDone={() => setOpen(null)} /> : null}
    </>
  );
}

/** Workflow payloads differ by request type; the key's suffix says how to print the value. */
export function payloadRows(payload: Record<string, unknown>) {
  return Object.entries(payload).flatMap(([k, v]) => {
    if (v === null || v === undefined || typeof v === 'object' || /Id$/.test(k)) return [];
    const label = humanize(k.replace(/(Minor|Milli)$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
    const text = /Minor$/.test(k) && typeof v === 'number' ? money(v) : /Milli$/.test(k) && typeof v === 'number' ? qty(v) : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : /^[a-z]+(_[a-z]+)*$/.test(String(v)) ? humanize(String(v)) : String(v);
    return [{ label, value: text }];
  });
}

function Detail({ t, onDone }: { t: ApprovalTask; onDone: () => void }) {
  const [comment, setComment] = useState('');
  const branch = useSession((s) => s.session?.branches.find((b) => b.id === t.branchId)?.name);
  const act = useWrite((action: 'approve' | 'reject' | 'done') => api.post(`/approvals/${t.id}/${action}`, comment.trim() ? { comment: comment.trim() } : {}), (_o, action) => {
    toast(action === 'approve' ? 'Approved' : action === 'reject' ? 'Rejected' : 'Task completed');
    onDone();
  });
  const pending = t.status === 'pending' && t.canDecide;
  const href = mobileHref(t.link);
  // The decision stays in the footer, so it is visible however long the request is.
  const footer = !pending ? undefined : t.kind === 'task' ? <Button label="Mark as done" loading={act.isPending} onPress={() => act.mutate('done')} /> : (
    <View style={s.actions}>
      <Button kind="secondary" label="Reject" style={s.flex} disabled={act.isPending} onPress={() => act.mutate('reject')} />
      <Button label="Approve" style={s.flex} loading={act.isPending} onPress={() => act.mutate('approve')} />
    </View>
  );
  return (
    <BottomSheet open title={t.kind === 'task' ? 'Task' : 'Request'} onClose={act.isPending ? () => undefined : onDone} footer={footer}>
      {act.isError ? <Notice tone="danger">{errorText(act.error)}</Notice> : null}
      <View style={s.tight}><Txt v="heading">{t.summary}</Txt><StatusBadge {...statusBadge(t.status)} /></View>
      <Panel>
        <Field label="Record" value={t.entityLabel} />
        {payloadRows(t.payload ?? {}).map((r) => <Field key={r.label} {...r} />)}
        {branch ? <Field label="Branch" value={branch} /> : null}
        <Field label="Requested by" value={t.requestedByName ?? 'System'} />
        <Field label="Requested" value={dateTime(t.createdAt)} />
        <Field label="Assigned to" value={t.assignee.name ?? '—'} />
        {t.escalatedAt ? <Field label="Escalated" value={dateTime(t.escalatedAt)} /> : null}
        {t.decidedAt ? <Field label="Decided" value={`${t.decidedByName ?? 'System'}, ${dateTime(t.decidedAt)}`} /> : null}
        {t.comment ? <Field label="Comment" value={t.comment} /> : null}
      </Panel>
      {t.note ? <Notice>{t.note}</Notice> : null}
      {href ? <Button kind="secondary" label="Open the record" onPress={() => { onDone(); router.push(href); }} /> : null}
      {pending ? <TextInput label="Comment (optional)" value={comment} onChangeText={setComment} multiline maxLength={500} editable={!act.isPending} />
        : t.status === 'pending' ? <Txt v="small" c={color.ink3}>Waiting for {t.assignee.name ?? 'someone else'} to decide.</Txt> : null}
    </BottomSheet>
  );
}
const s = StyleSheet.create({ tight: { gap: space.sm }, actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 } });
