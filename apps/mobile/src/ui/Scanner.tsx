import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Flashlight, FlashlightOff, X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Linking, Modal, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Button, IconButton, Txt } from './base';
import { TextInput } from './inputs';
import { EmptyState } from './states';
import { color, radius, space } from './theme';

type Props = { title?: string; action?: string; onCode: (code: string) => Promise<string | null>; onClose: () => void; keepOpen?: boolean };
/** Full-screen barcode scanner. `onCode` returns a message to show, or null to close. */
export function Scanner({ open, ...p }: Props & { open: boolean }) {
  return <Modal visible={open} animationType="slide" onRequestClose={p.onClose}><SafeAreaProvider>{open ? <Body {...p} /> : null}</SafeAreaProvider></Modal>;
}

function Body({ onCode, onClose, keepOpen, title = 'Scan barcode', action = 'Find item' }: Props) {
  const [permission, ask] = useCameraPermissions();
  const [message, setMessage] = useState('Point the camera at a barcode');
  const [torch, setTorch] = useState(false);
  const [typed, setTyped] = useState('');
  const busy = useRef(false);
  const last = useRef({ code: '', at: 0 });

  const handle = async (raw: string) => {
    const code = raw.trim();
    // The camera reports the same label many times a second.
    if (!code || busy.current || (last.current.code === code && Date.now() - last.current.at < 1800)) return;
    busy.current = true;
    setMessage('Looking up the item…');
    const text = await onCode(code).catch((e: Error) => e.message);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    last.current = { code, at: Date.now() };
    busy.current = false;
    if (text === null && !keepOpen) onClose();
    else setMessage(text ?? 'Added');
  };

  return (
    <SafeAreaView style={s.page}>
      <View style={s.head}>
        <IconButton icon={X} label="Close scanner" tint="#ffffff" onPress={onClose} />
        <Txt v="heading" c="#ffffff" style={s.flex}>{title}</Txt>
        {permission?.granted ? <IconButton icon={torch ? FlashlightOff : Flashlight} label={torch ? 'Turn torch off' : 'Turn torch on'} tint="#ffffff" onPress={() => setTorch(!torch)} /> : null}
      </View>
      <View style={s.camera}>
        {permission?.granted ? (
          <>
            <CameraView style={StyleSheet.absoluteFill} enableTorch={torch} barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'itf14', 'qr', 'datamatrix'] }} onBarcodeScanned={(r: BarcodeScanningResult) => void handle(r.data)} />
            <View pointerEvents="none" style={s.frame} />
          </>
        ) : permission ? (
          <View style={s.ask}>
            <EmptyState title="Camera access is off" body="The camera is used only to read barcodes. You can also type the code below." action={{ label: permission.canAskAgain ? 'Allow camera' : 'Open settings', onPress: () => void (permission.canAskAgain ? ask() : Linking.openSettings()) }} />
          </View>
        ) : null}
      </View>
      <View style={s.foot}>
        <Txt accessibilityLiveRegion="polite" style={s.center}>{message}</Txt>
        <TextInput label="Or type the code" value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} returnKeyType="done" onSubmitEditing={() => void handle(typed).then(() => setTyped(''))} />
        <Button kind="secondary" label={keepOpen ? 'Done' : action} onPress={() => (keepOpen && !typed ? onClose() : void handle(typed).then(() => setTyped('')))} />
      </View>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.rail }, flex: { flex: 1 }, head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs },
  camera: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, frame: { width: '78%', height: 170, borderRadius: radius.lg, borderWidth: 3, borderColor: color.mint },
  ask: { backgroundColor: color.surface, borderRadius: radius.lg, margin: space.lg }, foot: { backgroundColor: color.surface, padding: space.lg, gap: space.md }, center: { textAlign: 'center' },
});
