import { useIsFocused } from 'expo-router';
import { X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { Button, IconButton, Txt } from './base';
import { useSidePadding, useSides } from './sides';
import { color, radius, space } from './theme';

function Body({ title, onClose, children, footer, scroll = true }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; scroll?: boolean }) {
  const { bottom, top } = useSafeAreaInsets();
  const sides = useSidePadding();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.fill, { paddingTop: top + space.xl }, sides]}>
      <Pressable accessibilityLabel="Close" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} />
      <View accessibilityViewIsModal style={[s.sheet, !scroll && s.tall]}>
        <View style={s.head}><Txt v="heading" accessibilityRole="header" style={s.flex}>{title}</Txt><IconButton icon={X} label="Close" onPress={onClose} /></View>
        {scroll ? <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>{children}</ScrollView> : <View style={s.flex}>{children}</View>}
        <View style={[footer ? s.footer : null, { paddingBottom: bottom + (footer ? space.md : 0) }]}>{footer}</View>
      </View>
    </KeyboardAvoidingView>
  );
}

export function BottomSheet({ open, ...p }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; scroll?: boolean }) {
  // A link can open another screen while a sheet is up. Modals float above every screen, so hide it until its own screen is back.
  const shown = useIsFocused() && open;
  return (
    <Modal visible={shown} transparent animationType="slide" onRequestClose={p.onClose} statusBarTranslucent navigationBarTranslucent>
      <SafeAreaProvider>{shown ? <Body {...p} /> : null}</SafeAreaProvider>
    </Modal>
  );
}

export function ConfirmationDialog({ open, title, body, confirm, danger, loading, onConfirm, onClose, children }: { open: boolean; title: string; body?: string; confirm: string; danger?: boolean; loading?: boolean; onConfirm: () => void; onClose: () => void; children?: ReactNode }) {
  return (
    <BottomSheet
      open={open} title={title} onClose={loading ? () => undefined : onClose}
      footer={<View style={s.actions}><Button kind="secondary" label="Cancel" onPress={onClose} disabled={loading} style={s.flex} /><Button kind={danger ? 'danger' : 'primary'} label={confirm} onPress={onConfirm} loading={loading} style={s.flex} /></View>}
    >
      {body ? <Txt c={color.ink2}>{body}</Txt> : null}
      {children}
    </BottomSheet>
  );
}

type Toast = { id: number; text: string; tone: 'ok' | 'error' };
export const useToast = create<{ toast: Toast | null }>(() => ({ toast: null }));
export function toast(text: string, tone: Toast['tone'] = 'ok') {
  const id = Date.now();
  useToast.setState({ toast: { id, text, tone } });
  setTimeout(() => {
    if (useToast.getState().toast?.id === id) useToast.setState({ toast: null });
  }, tone === 'error' ? 6000 : 3500);
}
export function ToastHost() {
  const t = useToast((x) => x.toast);
  const { bottom } = useSafeAreaInsets();
  const sides = useSides(space.lg);
  if (!t) return null;
  return (
    <View pointerEvents="box-none" style={[s.toastWrap, { bottom: bottom + 72, ...sides }]}>
      <Pressable accessibilityRole="alert" accessibilityLiveRegion="polite" onPress={() => useToast.setState({ toast: null })} style={[s.toast, t.tone === 'error' && s.toastError]}>
        <Txt v="label" c="#ffffff">{t.text}</Txt>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  fill: { flex: 1, justifyContent: 'flex-end', backgroundColor: color.scrim },
  sheet: { backgroundColor: color.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '100%', flexShrink: 1, width: '100%', maxWidth: 640, alignSelf: 'center' },
  tall: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.lg, paddingRight: space.xs, paddingVertical: space.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.lineStrong },
  content: { padding: space.lg, gap: space.lg },
  footer: { paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.lineStrong },
  actions: { flexDirection: 'row', gap: space.md },
  toastWrap: { position: 'absolute', alignItems: 'center' },
  toast: { backgroundColor: color.rail, borderRadius: radius.lg, paddingHorizontal: space.lg, paddingVertical: space.md, maxWidth: 560 },
  toastError: { backgroundColor: color.danger },
});
