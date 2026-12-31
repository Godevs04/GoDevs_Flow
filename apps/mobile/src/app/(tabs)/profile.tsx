import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { api, refresh } from '@/api/client';
import { useWrite } from '@/api/hooks';
import { usePendingOrder } from '@/features/orders/submit';
import { usePendingReceipt } from '@/features/receiving/submit';
import { usePending } from '@/features/sales/submit';
import { HelpEntry } from '@/features/support/HelpEntry';
import { APP_ENV, APP_VERSION, SITE } from '@/lib/env';
import { date, humanize } from '@/lib/format';
import { errorText, setBiometric, signOut, useCan, useSession } from '@/session/store';
import { Avatar, Button, Field, ListItem, Notice, Panel, TextLink, Txt } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { Screen } from '@/ui/screen';
import { ConfirmationDialog, toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

export default function Profile() {
  const { session, biometric } = useSession();
  const can = useCan();
  const sale = usePending((s) => s.pending);
  const receipt = usePendingReceipt((s) => s.pending);
  const order = usePendingOrder((s) => s.pending);
  const waiting = [sale && 'sale', receipt && 'receipt', order && 'order'].filter(Boolean);
  const unconfirmed = waiting.join(' and ');
  const [asking, setAsking] = useState<'out' | 'switch' | null>(null);
  const [busy, setBusy] = useState(false);
  if (!session) return null;
  const { user, organization: org, subscription: sub, branchAccess } = session;
  const toggle = async (on: boolean) => {
    const problem = await setBiometric(on);
    if (problem) toast(problem, 'error');
  };
  return (
    <Screen>
      <View style={s.who}><Avatar name={user.name} size={56} /><View style={s.flex}><Txt v="heading">{user.name}</Txt><Txt v="small" c={color.ink3}>{user.email}</Txt></View></View>
      {session.confirmEmail ? <ConfirmEmail email={user.email} owner={session.grants.includes('*')} /> : null}
      <Panel title="Business">
        <View style={s.pad}>
          <Field label="Name" value={org.name} />
          <Field label="Access" value={session.grants.includes('*') ? 'Full access' : 'Set by your role'} />
          <Field label="Branches" value={branchAccess.all ? 'All' : session.branches.map((b) => b.name).join(', ') || 'None'} />
          {sub ? <Field label="Plan" value={`${humanize(sub.planCode)}, until ${date(sub.currentPeriodEnd)}`} /> : null}
        </View>
        {can('core.subscription.view') ? <ListItem title="Plan and use" chevron onPress={() => router.push('/plan')} /> : null}
        {can('core.organization.configure') ? <ListItem title="About your business" chevron onPress={() => router.push('/about-business')} /> : null}
        {can('accounting.opening.manage') ? <ListItem title="Moving in from another program" chevron onPress={() => router.push('/moving-in')} /> : null}
      </Panel>
      {session.branches.length > 1 ? <View style={s.tight}><Txt v="heading">Active branch</Txt><BranchPicker /></View> : null}
      <Panel title="Security">
        <View style={s.lock}>
          <View style={s.flex}><Txt v="label">App lock</Txt><Txt v="small" c={color.ink3}>Ask for Face ID, fingerprint or passcode when opening the app, and after 5 minutes away.</Txt></View>
          <Switch accessibilityLabel="App lock" value={biometric} onValueChange={(v) => void toggle(v)} trackColor={{ true: color.brand, false: color.lineStrong }} />
        </View>
      </Panel>
      <HelpEntry />
      <Panel title="About">
        <ListItem first title="Privacy policy" chevron onPress={() => void Linking.openURL(`${SITE}/privacy`)} />
        <ListItem title="Terms and conditions" chevron onPress={() => void Linking.openURL(`${SITE}/terms`)} />
        <ListItem title="Contact support" chevron onPress={() => void Linking.openURL(`${SITE}/contact`)} />
        <ListItem title="Delete account" chevron onPress={() => router.push('/delete-account')} />
      </Panel>
      <View style={s.tight}>
        <Button kind="secondary" label="Switch business" onPress={() => setAsking('switch')} />
        <Button kind="secondary" label="Sign out" onPress={() => setAsking('out')} />
      </View>
      <Txt v="caption" c={color.ink3} style={s.center}>Version {APP_VERSION}{APP_ENV === 'production' ? '' : ` · ${APP_ENV}`}</Txt>
      <ConfirmationDialog
        open={!!asking} title={asking === 'switch' ? 'Switch business?' : 'Sign out?'} confirm={asking === 'switch' ? 'Continue' : 'Sign out'} loading={busy} onClose={() => setAsking(null)}
        body={`${asking === 'switch' ? 'You will sign in to the other business with your password. ' : ''}Items in an unfinished cart are discarded.${unconfirmed ? ` The unconfirmed ${unconfirmed} ${waiting.length > 1 ? 'stay' : 'stays'} on this phone until you sign in here again.` : ''}`}
        onConfirm={() => { setBusy(true); void signOut().finally(() => setBusy(false)); }}
      />
    </Screen>
  );
}

/** Shown until the address is confirmed. Everything works without it. */
/** An owner got the link when registering. Staff are asked once an alert could not be mailed to them, and have had none. */
function ConfirmEmail({ email, owner }: { email: string; owner: boolean }) {
  const send = useWrite(() => api.post<{ status: 'sent' | 'confirmed' }>('/auth/verify-email/send'), (r) => { if (r.status === 'confirmed') { toast('Your email is confirmed already'); void refresh(); } });
  const sent = send.data?.status === 'sent';
  return (
    <Notice tone={send.isError ? 'warning' : 'info'} action={sent ? undefined : <TextLink label={send.isPending ? 'Sending…' : owner ? 'Send the link again' : 'Send me a link'} onPress={() => { if (!send.isPending) send.mutate(undefined); }} />}>
      {sent ? `${owner ? 'A new' : 'A'} link is on its way to ${email}. Open it to confirm the address.` : send.isError ? errorText(send.error) : owner ? `Please confirm your email. Open the link we sent to ${email}.` : `To get alerts by email, confirm your address ${email}.`}
    </Notice>
  );
}
const s = StyleSheet.create({ who: { flexDirection: 'row', alignItems: 'center', gap: space.lg }, flex: { flex: 1 }, pad: { paddingVertical: space.sm }, tight: { gap: space.sm }, lock: { flexDirection: 'row', alignItems: 'center', gap: space.lg, padding: space.lg }, center: { textAlign: 'center' } });
