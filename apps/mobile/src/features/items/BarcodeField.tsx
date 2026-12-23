import { router } from 'expo-router';
import { ScanLine } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi, useDebounced } from '@/api/hooks';
import { money } from '@/lib/format';
import { Button, IconButton, Notice, TextLink } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { Scanner } from '@/ui/Scanner';
import { color, space } from '@/ui/theme';

export interface Suggestion { name?: string; brand?: string; description?: string; hsn?: string; unit?: string; mrpMinor?: number; source?: string }
interface Check { code: string; problem: string | null; usedBy: { id: string; name: string; status: string } | null; available: boolean; suggestion: Suggestion | null }

/** Scan or type a code. The server says whether it looks right, who has it already, and what a connected product service knows about it. */
export function BarcodeField({ value, productId, onChange, onSuggestion, error, hint }: { value: string; productId?: string; onChange: (v: string) => void; onSuggestion?: (s: Suggestion) => void; error?: string; hint?: string }) {
  const [scan, setScan] = useState(false);
  const [used, setUsed] = useState<string | null>(null);
  const code = useDebounced(value.trim(), 500);
  const check = useApi<Check>('/products/barcode-check', { code, productId }, { enabled: code.length >= 3 });
  const c = check.data?.code === value.trim() ? check.data : undefined;
  const s = c?.suggestion;
  const taken = c?.usedBy;
  return (
    <View style={st.gap}>
      <TextInput label="Barcode (optional)" hint={hint} value={value} onChangeText={onChange} error={c?.usedBy ? 'Already in use' : error} autoCapitalize="characters" autoCorrect={false} maxLength={32} end={<IconButton icon={ScanLine} label="Scan barcode" tint={color.brand} onPress={() => setScan(true)} />} />
      {taken ? <Notice tone="danger" action={<TextLink label="Open that item" onPress={() => router.push({ pathname: '/products/[id]', params: { id: taken.id } })} />}>{`This code is on ${taken.name}${taken.status === 'archived' ? ', which is archived. You can restore it instead of adding it again' : ''}.`}</Notice> : c?.problem ? <Notice tone="warning">{c.problem}</Notice> : null}
      {s && onSuggestion && used !== c.code ? (
        <Notice tone="info" action={<Button kind="secondary" label="Use these details" onPress={() => { setUsed(c.code); onSuggestion(s); }} />}>
          {`${s.source ?? 'The product service'} knows this code: ${[s.name, s.brand, s.mrpMinor ? `MRP ${money(s.mrpMinor)}` : ''].filter(Boolean).join(', ')}. Check everything against the pack before you save.`}
        </Notice>
      ) : c && !c.usedBy && c.available && !s ? <Notice>No details were found for this code. Enter them below.</Notice> : null}
      <Scanner open={scan} action="Use this code" onClose={() => setScan(false)} onCode={(x) => { onChange(x); return Promise.resolve(null); }} />
    </View>
  );
}
const st = StyleSheet.create({ gap: { gap: space.sm } });
