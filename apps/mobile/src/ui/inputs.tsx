import DateTimePicker from '@react-native-community/datetimepicker';
import { CalendarDays, Check, ChevronDown, Clock, Eye, EyeOff, Search, X } from 'lucide-react-native';
import { useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, TextInput as RNInput, View, type TextInputProps } from 'react-native';
import { date as fmtDate, isoDay } from '@/lib/format';
import { Button, IconButton, Txt } from './base';
import { BottomSheet } from './sheet';
import { EmptyState } from './states';
import { color, font, radius, space, TOUCH } from './theme';

function Labelled({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <View style={s.group}>
      <Txt v="label" c={color.ink2}>{label}</Txt>
      {children}
      {error ? <Txt v="small" c={color.danger} accessibilityLiveRegion="polite">{error}</Txt> : hint ? <Txt v="small" c={color.ink3}>{hint}</Txt> : null}
    </View>
  );
}

export type InputRef = ComponentRef<typeof RNInput>;
type InputProps = Omit<TextInputProps, 'ref'> & { label: string; error?: string; hint?: string; end?: ReactNode; prefix?: string; ref?: Ref<InputRef> };
export function TextInput({ label, error, hint, end, prefix, style, onFocus, onBlur, ...p }: InputProps) {
  const [on, setOn] = useState(false);
  return (
    <Labelled label={label} error={error} hint={hint}>
      <View style={[s.box, on && s.focus, !!error && s.bad, p.multiline && s.multi]}>
        {prefix ? <Txt c={color.ink3}>{prefix}</Txt> : null}
        <RNInput
          accessibilityLabel={error ? `${label}, ${error}` : label} placeholderTextColor={color.ink3} maxFontSizeMultiplier={1.6} {...p}
          onFocus={(e) => { setOn(true); onFocus?.(e); }} onBlur={(e) => { setOn(false); onBlur?.(e); }}
          style={[s.input, p.multiline && s.multiInput, style]}
        />
        {end}
      </View>
    </Labelled>
  );
}

export function PasswordInput(p: Omit<InputProps, 'end' | 'secureTextEntry'>) {
  const [show, setShow] = useState(false);
  return <TextInput autoCapitalize="none" autoCorrect={false} autoComplete="current-password" textContentType="password" {...p} secureTextEntry={!show} end={<IconButton icon={show ? EyeOff : Eye} label={show ? 'Hide password' : 'Show password'} onPress={() => setShow(!show)} tint={color.ink3} />} />;
}

export function SearchInput({ value, onChange, placeholder, end, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; end?: ReactNode; autoFocus?: boolean }) {
  return (
    <View style={[s.box, s.search]}>
      <Search size={19} color={color.ink3} />
      <RNInput accessibilityLabel={placeholder} accessibilityRole="search" value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={color.ink3} autoCapitalize="none" autoCorrect={false} autoFocus={autoFocus} returnKeyType="search" maxFontSizeMultiplier={1.6} style={s.input} />
      {value ? <IconButton icon={X} label="Clear search" onPress={() => onChange('')} tint={color.ink3} /> : null}
      {end}
    </View>
  );
}

function PickerBox({ text, placeholder, icon: Icon, onPress, label, error }: { text?: string; placeholder: string; icon: typeof ChevronDown; onPress: () => void; label: string; error?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${text ?? placeholder}`} onPress={onPress} style={({ pressed }) => [s.box, !!error && s.bad, pressed && s.focus]}>
      <Txt numberOfLines={1} c={text ? color.ink : color.ink3} style={s.flex}>{text ?? placeholder}</Txt>
      <Icon size={19} color={color.ink3} />
    </Pressable>
  );
}

export interface Option { value: string; label: string; sub?: string }
export function SelectField({ label, value, options, onChange, placeholder = 'Choose', error, hint }: { label: string; value: string | null | undefined; options: Option[]; onChange: (v: string) => void; placeholder?: string; error?: string; hint?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const shown = q ? options.filter((o) => `${o.label} ${o.sub ?? ''}`.toLowerCase().includes(q.toLowerCase())) : options;
  const close = () => { setOpen(false); setQ(''); };
  return (
    <Labelled label={label} error={error} hint={hint}>
      <PickerBox label={label} text={options.find((o) => o.value === value)?.label} placeholder={placeholder} icon={ChevronDown} error={error} onPress={() => setOpen(true)} />
      <BottomSheet open={open} title={label} onClose={close} scroll={false}>
        {options.length > 8 ? <View style={s.pad}><SearchInput value={q} onChange={setQ} placeholder={`Search ${label.toLowerCase()}`} /></View> : null}
        <FlatList
          data={shown} keyExtractor={(o) => o.value} keyboardShouldPersistTaps="handled" ListEmptyComponent={<EmptyState title="Nothing matches" />}
          renderItem={({ item: o }) => (
            <Pressable accessibilityRole="radio" accessibilityState={{ checked: o.value === value }} onPress={() => { onChange(o.value); close(); }} style={({ pressed }) => [s.option, pressed && s.focus]}>
              <View style={s.flex}><Txt>{o.label}</Txt>{o.sub ? <Txt v="small" c={color.ink3}>{o.sub}</Txt> : null}</View>
              {o.value === value ? <Check size={20} color={color.brand} /> : null}
            </Pressable>
          )}
        />
      </BottomSheet>
    </Labelled>
  );
}

function Picker({ mode, label, value, text, onChange, min, max, error, placeholder, icon }: { mode: 'date' | 'time'; label: string; value: Date; text?: string; onChange: (d: Date) => void; min?: Date; max?: Date; error?: string; placeholder: string; icon: typeof ChevronDown }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const ios = Platform.OS === 'ios';
  const picker = <DateTimePicker mode={mode} value={ios ? draft : value} minimumDate={min} maximumDate={max} display={ios ? (mode === 'date' ? 'inline' : 'spinner') : 'default'} accentColor={color.brand} themeVariant="light" onChange={(e, d) => { if (ios) { if (d) setDraft(d); return; } setOpen(false); if (e.type === 'set' && d) onChange(d); }} />;
  return (
    <Labelled label={label} error={error}>
      <PickerBox label={label} text={text} placeholder={placeholder} icon={icon} error={error} onPress={() => { setDraft(value); setOpen(true); }} />
      {ios ? <BottomSheet open={open} title={label} onClose={() => setOpen(false)} footer={<Button label="Use this" onPress={() => { onChange(draft); setOpen(false); }} />}>{picker}</BottomSheet> : open ? picker : null}
    </Labelled>
  );
}

/** Value is a calendar day, YYYY-MM-DD. */
export function DatePicker({ value, onChange, min, max, ...p }: { label: string; value: string; onChange: (v: string) => void; min?: string; max?: string; error?: string }) {
  const at = (v?: string) => (v ? new Date(`${v}T12:00:00`) : undefined);
  return <Picker mode="date" icon={CalendarDays} placeholder="Choose a date" {...p} value={at(value) ?? new Date()} text={value ? fmtDate(value) : undefined} min={at(min)} max={at(max)} onChange={(d) => onChange(isoDay(d))} />;
}

/** Value is HH:MM, 24-hour. */
export function TimePicker({ value, onChange, ...p }: { label: string; value: string; onChange: (v: string) => void; error?: string }) {
  const [h, m] = (value || '09:00').split(':').map(Number);
  const d = new Date();
  d.setHours(h ?? 9, m ?? 0, 0, 0);
  return <Picker mode="time" icon={Clock} placeholder="Choose a time" {...p} value={d} text={value || undefined} onChange={(x) => onChange(`${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`)} />;
}

/** One-of-many filter. Scrolls sideways when the choices do not fit. */
export function FilterChips<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" accessibilityLabel={label} keyboardShouldPersistTaps="handled" style={s.chipRow} contentContainerStyle={s.chips}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(o.value)} hitSlop={{ top: 5, bottom: 5 }} style={[s.chip, on && s.chipOn]}>
            <Txt v="label" c={on ? '#ffffff' : color.ink2}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  group: { gap: 6 },
  box: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm, backgroundColor: color.surface, borderWidth: 1, borderColor: color.lineStrong, borderRadius: radius.md, paddingLeft: space.md, paddingRight: space.xs },
  focus: { borderColor: color.brand, backgroundColor: color.brandSoft },
  bad: { borderColor: color.danger },
  multi: { alignItems: 'flex-start', paddingVertical: space.sm },
  search: { minHeight: TOUCH + 2 },
  input: { flex: 1, minHeight: 44, fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 0, paddingRight: space.sm },
  multiInput: { minHeight: 72, textAlignVertical: 'top' },
  pad: { padding: space.md },
  option: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  chipRow: { flexGrow: 0 },
  chips: { gap: space.sm, paddingVertical: 2 },
  chip: { minHeight: 38, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: color.lineStrong, backgroundColor: color.surface, paddingHorizontal: 14 },
  chipOn: { backgroundColor: color.rail, borderColor: color.rail },
});
