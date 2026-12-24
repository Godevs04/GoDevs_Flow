import type { CustomFieldDef } from '@godevsflow/shared/customization';
import { View } from 'react-native';
import { useApi } from '@/api/hooks';
import { Txt } from '@/ui/base';
import { DatePicker, SelectField, TextInput } from '@/ui/inputs';
import { Toggle } from '@/ui/Toggle';
import { color, space } from '@/ui/theme';

/** Extra details this business set up on the website. */
export const useItemFields = () => useApi<{ fields: CustomFieldDef[] }>('/custom-fields/product');
export const useSupplierFields = () => useApi<{ fields: CustomFieldDef[] }>('/custom-fields/supplier');

export function CustomFields({ defs, value, onChange, errors }: { defs: CustomFieldDef[]; value: Record<string, unknown>; onChange: (v: Record<string, unknown>) => void; errors: Record<string, string> }) {
  return defs.map((d) => {
    const v = value[d.key];
    const set = (x: unknown) => onChange({ ...value, [d.key]: x });
    const p = { label: d.required ? d.label : `${d.label} (optional)`, error: errors[`custom.${d.key}`] };
    const text = v == null ? '' : String(v);
    if (d.type === 'checkbox') return <Toggle key={d.key} label={d.label} hint={d.helpText} value={!!v} onChange={set} />;
    if (d.type === 'date') return <DatePicker key={d.key} {...p} value={text} onChange={set} />;
    if (d.type === 'dropdown') return <SelectField key={d.key} {...p} hint={d.helpText} value={text} onChange={set} options={[...(d.required ? [] : [{ value: '', label: 'None' }]), ...(d.options ?? []).map((o) => ({ value: o, label: o }))]} />;
    if (d.type === 'multiselect') {
      const on = Array.isArray(v) ? (v as string[]) : [];
      return <View key={d.key} style={{ gap: space.xs }}><Txt v="label" c={color.ink2}>{p.label}</Txt>{(d.options ?? []).map((o) => <Toggle key={o} label={o} value={on.includes(o)} onChange={(yes) => set(yes ? [...on, o] : on.filter((x) => x !== o))} />)}{p.error ? <Txt v="small" c={color.danger}>{p.error}</Txt> : null}</View>;
    }
    // Numbers are sent as typed; the server reads them and says what is wrong.
    return <TextInput key={d.key} {...p} hint={d.helpText} value={text} keyboardType={d.type === 'number' ? 'numbers-and-punctuation' : undefined} onChangeText={set} />;
  });
}
