import { router, type Href } from 'expo-router';
import { Check, Circle } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { experienceFor, wordsFor } from '@godevsflow/shared/industry';
import { api, ApiError, refresh } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { Entry } from '@/features/modules';
import { money, qty } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, ListItem, MetricSummary, Notice, Panel, TextLink, Txt } from '@/ui/base';
import { BottomSheet, toast } from '@/ui/sheet';
import { ErrorState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

/** The business's own words: designs in a boutique, departments in a supermarket. */
export const useWords = () => wordsFor(useSession((s) => s.session?.organization.industry));
export const useTrade = () => experienceFor(useSession((s) => s.session?.organization.industry));
export function useEntryLabel() {
  const w = useWords();
  return (e: Entry) => (e.label === 'Products' ? w.items : e.label);
}

interface Guide { industry: { key: string; name: string } | null; canApply: boolean; complete: boolean; steps: { key: string; title: string; detail: string; path: string; optional: boolean; done: boolean }[] }
/** Steps with a screen in the app. The others are done on the website. */
const HERE: Record<string, Href> = { shift: '/shift', first_bill: '/pos', items: '/products/new' };

export function SetupGuide() {
  const q = useApi<Guide>('/setup/guide');
  const [reviewing, setReviewing] = useState(false);
  if (!q.data) return null;
  const { steps, industry, canApply, complete } = q.data;
  if ((complete || !steps.length) && !canApply) return null;
  const done = steps.filter((x) => x.done).length;
  const left = steps.filter((x) => !x.done);
  return (
    <Panel title={industry ? `Get started: ${industry.name}` : 'Set up your organisation'}>
      <View style={s.pad}><Txt v="small" c={color.ink3}>{`${done} of ${steps.length} done`}</Txt></View>
      {canApply && industry ? (
        <View style={s.pad}>
          <Txt v="small">{`There is a newer setup for ${industry.name.toLowerCase()}. See what it adds before you apply it. Nothing you already changed is touched.`}</Txt>
          <Button kind="secondary" label="See and apply" onPress={() => setReviewing(true)} />
          {reviewing ? <SetupSheet onClose={() => setReviewing(false)} /> : null}
        </View>
      ) : null}
      {left.map((x) => {
        const href = HERE[x.key];
        return <ListItem key={x.key} icon={Circle} title={x.title} sub={href ? x.detail : `${x.detail} Do this on the website.`} meta={x.optional ? 'Optional' : null} {...(href ? { chevron: true, onPress: () => router.push(href) } : {})} />;
      })}
      {done ? <View style={s.done}><Check size={16} color={color.positive} /><Txt v="small" c={color.ink3} style={s.flex}>{steps.filter((x) => x.done).map((x) => x.title).join(', ')}</Txt></View> : null}
    </Panel>
  );
}

interface Review { isNew: boolean; categories: string[]; roles: { missing: { key: string; name: string; description: string }[]; behind: { key: string; name: string }[] } }
/** What applying adds. Roles that differ from the standard are only changed on the website, one by one. */
function SetupSheet({ onClose }: { onClose: () => void }) {
  const mayRoles = useCan()('core.role.manage');
  const q = useApi<Review>('/setup/industry');
  const apply = useWrite(() => api.post('/setup/industry', { updateRoles: [] }), () => { void refresh(); toast('Your workspace is set up for your trade'); onClose(); });
  const r = q.data;
  return (
    <BottomSheet open title="Apply setup" onClose={onClose} footer={<Button label="Apply setup" disabled={!r || (!r.isNew && !(mayRoles && r.roles.missing.length))} loading={apply.isPending} onPress={() => apply.mutate(undefined)} />}>
      {apply.isError ? <Notice tone="danger">{writeError(apply.error)}</Notice> : null}
      <Txt>This only adds. Modules you switched off, your groups, prices and records stay as they are.</Txt>
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !r ? <Skeleton rows={3} /> : (
        <>
          {r.isNew ? <Txt>{`Modules of your trade that you have not chosen yourself are switched on.${r.categories.length ? ` These groups are added: ${r.categories.join(', ')}.` : ''}`}</Txt> : null}
          {r.roles.missing.length ? <Panel title={mayRoles ? 'New roles' : 'New roles, added by someone who manages roles'}>{r.roles.missing.map((x, i) => <ListItem key={x.key} first={!i} title={x.name} sub={x.description} />)}</Panel> : null}
          {r.roles.behind.length ? <Notice>{`These roles differ from the standard and stay as they are: ${r.roles.behind.map((x) => x.name).join(', ')}. You can update them one by one on the website.`}</Notice> : null}
        </>
      )}
    </BottomSheet>
  );
}

type Kind = 'money' | 'qty' | 'count' | 'days';
interface Insight { key: string; title: string; value?: number; kind?: Kind; note?: string; rows?: { name: string; note?: string; value: number; kind: Kind; unit?: string }[]; empty?: string; report?: string }
const show = (v: number, kind?: Kind, unit?: string) => (kind === 'money' ? money(v) : kind === 'qty' ? qty(v, unit) : kind === 'days' ? `${v} ${v === 1 ? 'day' : 'days'}` : v.toLocaleString('en-IN'));

/** The same figures as the website's home page, worked out by the server. */
export function TradeInsights() {
  const can = useCan();
  const branchId = useSession((x) => x.branchId);
  const q = useApi<{ items: Insight[] }>('/insights', { branchId });
  if (q.isPending) return <Skeleton rows={2} />;
  // An employee without any report right has no figures to see. That is not a fault.
  if (q.error instanceof ApiError && q.error.status === 403) return null;
  if (q.isError) return <Notice tone="warning" action={<TextLink label="Try again" onPress={() => void q.refetch()} />}>The figures for your trade did not load.</Notice>;
  const figures = q.data.items.filter((i) => !i.rows);
  return (
    <>
      {figures.length ? <MetricSummary items={figures.map((f) => ({ label: f.title, value: show(f.value ?? 0, f.kind), ...(f.note ? { note: f.note } : {}) }))} /> : null}
      {q.data.items.filter((i) => i.rows).map((l) => (
        <Panel key={l.key} title={l.title} action={l.report && (l.key === 'reorder' || can('pos.report.view')) ? <TextLink label="See all" onPress={() => router.push({ pathname: '/reports/[key]', params: { key: l.report ?? '' } })} /> : undefined}>
          {l.rows?.length ? l.rows.map((r, i) => <ListItem key={i} first={!i} title={r.name} sub={r.note} value={show(r.value, r.kind, r.unit)} />) : <View style={s.pad}><Txt v="small" c={color.ink3}>{l.empty}</Txt></View>}
        </Panel>
      ))}
    </>
  );
}
const s = StyleSheet.create({ pad: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md }, done: { flexDirection: 'row', gap: space.sm, padding: space.lg, alignItems: 'center' }, flex: { flex: 1 } });
