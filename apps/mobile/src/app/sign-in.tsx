import { zodResolver } from '@hookform/resolvers/zod';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { SITE } from '@/lib/env';
import { errorText, signIn, useSession } from '@/session/store';
import { Button, ListItem, Notice, Panel, Txt } from '@/ui/base';
import { PasswordInput, TextInput, type InputRef } from '@/ui/inputs';
import { useSidePadding } from '@/ui/sides';
import { color, space } from '@/ui/theme';

const schema = z.object({ email: z.string().trim().email('Enter a valid email address'), password: z.string().min(1, 'Enter your password') });
type Form = z.infer<typeof schema>;

export default function SignIn() {
  const { top, bottom } = useSafeAreaInsets();
  const sides = useSidePadding(space.xl);
  const notice = useSession((s) => s.notice);
  const last = useSession((s) => s.email);
  const { control, handleSubmit, formState, getValues } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { email: last, password: '' } });
  const [error, setError] = useState<string | null>(null);
  const [orgs, setOrgs] = useState<{ name: string; slug: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const pw = useRef<InputRef>(null);

  const go = async (v: Form, organizationSlug?: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await signIn({ ...v, organizationSlug });
    } catch (e) {
      const list = e instanceof ApiError ? e.details?.organizations : undefined;
      if (list?.length) setOrgs(list);
      else setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.page, sides, { paddingTop: top + space.xxl, paddingBottom: bottom + space.xl }]}>
        <View style={s.column}>
          <Image source={require('@/assets/brand/logo.png')} style={s.logo} contentFit="contain" contentPosition="left" accessibilityLabel="GoDevsFlow" />
          {orgs ? (
            <>
              <View style={s.head}><Txt v="title" accessibilityRole="header">Choose a business</Txt><Txt c={color.ink3}>Your email belongs to more than one. Pick the one to open.</Txt></View>
              {error ? <Notice tone="danger">{error}</Notice> : null}
              <Panel>{orgs.map((o, i) => <ListItem key={o.slug} first={!i} title={o.name} chevron onPress={() => void go(getValues(), o.slug)} />)}</Panel>
              <Button kind="quiet" label="Use another account" disabled={busy} onPress={() => { setOrgs(null); setError(null); }} />
            </>
          ) : (
            <>
              <View style={s.head}><Txt v="title" accessibilityRole="header">Sign in</Txt><Txt c={color.ink3}>Use the same email and password as on the web.</Txt></View>
              {error ? <Notice tone="danger">{error}</Notice> : notice ? <Notice tone="warning">{notice}</Notice> : null}
              <Controller control={control} name="email" render={({ field: f, fieldState }) => (
                <TextInput label="Email" value={f.value} onChangeText={f.onChange} onBlur={f.onBlur} error={fieldState.error?.message} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => pw.current?.focus()} />
              )} />
              <Controller control={control} name="password" render={({ field: f, fieldState }) => (
                <PasswordInput ref={pw} label="Password" value={f.value} onChangeText={f.onChange} onBlur={f.onBlur} error={fieldState.error?.message} returnKeyType="go" onSubmitEditing={() => void handleSubmit((v) => go(v))()} />
              )} />
              <Button label="Sign in" loading={busy || formState.isSubmitting} onPress={() => void handleSubmit((v) => go(v))()} />
              <Button kind="quiet" label="Forgot your password?" onPress={() => void Linking.openURL(`${SITE}/forgot-password`).catch(() => setError('No browser on this phone can open the page. Go to godevsflow.com on another device.'))} />
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.surface },
  page: { flexGrow: 1 },
  column: { width: '100%', maxWidth: 440, alignSelf: 'center', gap: space.lg },
  logo: { width: 200, height: 58, marginBottom: space.lg },
  head: { gap: 4, marginBottom: space.xs },
});
