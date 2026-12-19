import { Plus, Printer, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { FIELD_TYPES, type CustomEntity, type CustomFieldDef, type FieldsConfig, type PatternRule } from '@godevsflow/shared/customization';
import { cn as clsx } from '../../../lib/cn';
import { useCan } from '../../../lib/session';
import { Badge, Button, Checkbox, EmptyState, Field, Input, Select, toast } from '../../../ui';
import { useCatalog, useConfigList, useSaveConfig, type Catalog } from './api';
import { ConfiguredField } from './CustomFields';
import { HistoryDrawer, ListItem, ListPane, SaveBar, Section, errorAt, fieldErrors, slug, useReorder } from './kit';

export const TYPE_LABEL: Record<string, string> = {
  text: 'Text', textarea: 'Long text', number: 'Number', date: 'Date', dropdown: 'Dropdown', multiselect: 'Multi-select', checkbox: 'Checkbox', email: 'Email', phone: 'Phone',
};

type Def = CustomFieldDef & { _new?: boolean };

export function FieldsBuilder() {
  const catalog = useCatalog();
  const list = useConfigList<FieldsConfig>('fields');
  const [entity, setEntity] = useState<CustomEntity>('customer');
  const saved = list.data?.items.find((c) => c.key === entity);
  const counts = new Map(list.data?.items.map((c) => [c.key, c.data.fields.length]));
  return (
    <div className="grid min-h-[560px] grid-cols-[210px_1fr]">
      <ListPane title="Record types">
        {(catalog.data?.entities ?? []).map((e) => (
          <ListItem key={e.key} active={entity === e.key} onClick={() => setEntity(e.key)} title={e.label} meta={counts.get(e.key) ? `${counts.get(e.key)} custom field(s)` : 'No custom fields'} />
        ))}
      </ListPane>
      {catalog.data && <EntityFields key={`${entity}-${saved?.version ?? 0}`} entity={entity} label={catalog.data.entities.find((e) => e.key === entity)?.label ?? entity} saved={saved} catalog={catalog.data} />}
    </div>
  );
}

function EntityFields({ entity, label, saved, catalog }: { entity: CustomEntity; label: string; saved?: { version: number; data: FieldsConfig; updatedAt?: string; updatedByName?: string }; catalog: Catalog }) {
  const can = useCan();
  const editable = can('core.customization.configure');
  const initial = useMemo(() => (saved?.data.fields ?? []) as Def[], [saved]);
  const [fields, setFields] = useState<Def[]>(initial);
  const [sel, setSel] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [history, setHistory] = useState(false);
  const [preview, setPreview] = useState<Record<string, unknown>>({});
  const save = useSaveConfig<FieldsConfig>('fields');
  const dirty = JSON.stringify(fields) !== JSON.stringify(initial);
  useEffect(() => setSel((s) => Math.min(s, Math.max(0, fields.length - 1))), [fields.length]);
  const reorder = useReorder(fields, (next) => (setFields(next), setSel(next.indexOf(fields[sel]!))));
  const f = fields[sel];
  const update = (patch: Partial<InspectDef>) => setFields((all) => all.map((x, i) => (i === sel ? ({ ...x, ...patch } as Def) : x)));
  const add = () => {
    const n = fields.length + 1;
    setFields((all) => [...all, { key: `field_${n}`, label: `New field ${n}`, type: 'text', required: false, printOnInvoice: false, showInList: false, _new: true }]);
    setSel(fields.length);
  };
  const onSave = (note: string) =>
    save.mutate({ key: entity, data: { fields: fields.map(({ _new, ...d }) => clean(d)) }, expectedVersion: saved?.version ?? 0, note }, {
      onSuccess: (r) => (toast.success(`${label} fields saved as v${r.version}`), setErrors({})),
      onError: (e) => (setErrors(fieldErrors(e)), toast.error(e)),
    });

  return (
    <div className="flex min-w-0 flex-col">
      <div className="grid flex-1 grid-cols-[minmax(260px,1fr)_minmax(320px,1.2fr)]">
        <div className="flex min-w-0 flex-col border-r border-line">
          <div className="flex h-11 items-center justify-between border-b border-line px-3">
            <h2 className="text-[13px] font-semibold">Fields on {label.toLowerCase()}</h2>
            {editable && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={add} disabled={fields.length >= 40}>Add field</Button>}
          </div>
          {fields.length === 0 ? (
            <EmptyState title={`No custom fields on ${label.toLowerCase()}`} body="Add fields your business tracks — they appear in the create/edit form and the detail view, and are validated on save." action={editable ? <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={add}>Add the first field</Button> : undefined} />
          ) : (
            <ul data-reorder-list className="flex-1 space-y-0.5 overflow-y-auto p-1.5" aria-label={`${label} fields, in form order`}>
              {fields.map((d, i) => (
                <li key={i} {...(editable ? reorder.rowProps(i) : {})} className={clsx('group flex items-center gap-1 rounded-[9px] pr-2 data-[dragging]:opacity-40 data-[over]:ring-2 data-[over]:ring-brand/40', sel === i ? 'bg-brand-soft' : 'hover:bg-sunken', errorAt(errors, `fields.${i}`) && 'ring-1 ring-danger/50')}>
                  {editable ? reorder.grip(i, d.label) : <span className="w-2" />}
                  <button onClick={() => setSel(i)} aria-current={sel === i || undefined} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">{d.label}{d.required && <span className="text-danger"> *</span>}</span>
                      <span className="block truncate font-mono text-2xs text-ink-3">{d.key}</span>
                    </span>
                    {d.printOnInvoice && <Printer className="size-3.5 text-ink-3" aria-label="Printed on invoices" />}
                    <Badge>{TYPE_LABEL[d.type]}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {fields.length > 0 && (
            <div className="border-t border-line bg-sunken/40 p-3">
              <p className="mb-2 text-[11.5px] font-semibold tracking-[0.06em] text-ink-3 uppercase">Live preview</p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                {fields.map((d, i) => <ConfiguredField key={i} def={d} className={d.type === 'multiselect' ? 'col-span-2' : undefined} value={preview[d.key]} onChange={(v) => setPreview((p) => ({ ...p, [d.key]: v }))} />)}
              </div>
            </div>
          )}
        </div>
        <div className="min-w-0 overflow-y-auto">
          {f ? <FieldInspector key={sel} def={f} index={sel} editable={editable} errors={errors} catalog={catalog} entity={entity} onChange={update} onRemove={() => setFields((all) => all.filter((_, i) => i !== sel))} /> : <p className="p-6 text-[13px] text-ink-3">Select a field to edit its settings.</p>}
        </div>
      </div>
      <SaveBar version={saved?.version} updatedAt={saved?.updatedAt} updatedByName={saved?.updatedByName} dirty={dirty} saving={save.isPending} onSave={onSave} onDiscard={() => (setFields(initial), setErrors({}))} onHistory={() => setHistory(true)} />
      <HistoryDrawer<FieldsConfig> kind="fields" configKey={entity} title={`Fields on ${label.toLowerCase()}`} open={history} onClose={() => setHistory(false)} describe={(d) => <FieldsSummary fields={d.fields} />} />
    </div>
  );
}

/** Drops empty optional values so the saved config stays minimal and readable in history. */
function clean(d: CustomFieldDef): CustomFieldDef {
  const v = d.validation ? Object.fromEntries(Object.entries(d.validation).filter(([, x]) => x !== undefined && x !== null && (x as unknown) !== '')) : undefined;
  return {
    ...d,
    helpText: d.helpText?.trim() || undefined,
    options: d.type === 'dropdown' || d.type === 'multiselect' ? d.options : undefined,
    validation: v && Object.keys(v).length ? (v as CustomFieldDef['validation']) : undefined,
  };
}

export function FieldsSummary({ fields }: { fields: { key: string; label: string; type: string; required?: boolean; options?: string[]; showIf?: { field: string; equals: unknown }; validation?: { min?: number; max?: number; pattern?: unknown }; printOnInvoice?: boolean; showInList?: boolean }[] }) {
  if (!fields.length) return <p className="text-ink-3">No fields.</p>;
  return (
    <table className="w-full text-[12.5px]">
      <thead><tr className="text-left text-2xs text-ink-3 uppercase"><th className="py-1 font-semibold">Label</th><th className="font-semibold">Type</th><th className="font-semibold">Rules</th></tr></thead>
      <tbody>
        {fields.map((f) => (
          <tr key={f.key} className="border-t border-line align-top">
            <td className="py-1.5 pr-2">{f.label}<span className="block font-mono text-2xs text-ink-3">{f.key}</span></td>
            <td className="pr-2">{TYPE_LABEL[f.type]}</td>
            <td className="text-ink-2">{[f.required && 'Required', f.options?.length && f.options.join(' / '), f.validation?.pattern ? 'Format check' : null, f.validation?.min !== undefined && `min ${f.validation.min}`, f.validation?.max !== undefined && `max ${f.validation.max}`, f.printOnInvoice && 'Printed on bills', f.showInList && 'Column in list', f.showIf && `shows if ${f.showIf.field} = ${String(f.showIf.equals)}`].filter(Boolean).join(' · ') || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type InspectDef = Omit<CustomFieldDef, 'type' | 'printOnInvoice' | 'showInList'> & { type: string; printOnInvoice?: boolean; showInList?: boolean; _new?: boolean };

/** Record types whose list screens show `showInList` fields as columns (see CustomListCells). */
const LIST_ENTITIES: readonly CustomEntity[] = ['customer', 'supplier', 'product', 'employee'];

/** Settings shared by custom fields and form fields. */
export function FieldInspector({ def, index, editable, errors, catalog, entity, onChange, onRemove, types = FIELD_TYPES, extra }: {
  def: InspectDef; index: number; editable: boolean; errors: Record<string, string>; catalog: Catalog; entity?: CustomEntity;
  onChange: (p: Partial<InspectDef>) => void; onRemove: () => void; types?: readonly string[]; extra?: React.ReactNode;
}) {
  const e = (k: string) => errors[`fields.${index}.${k}`];
  const v = def.validation ?? {};
  const setV = (p: Partial<NonNullable<CustomFieldDef['validation']>>) => onChange({ validation: { ...v, ...p } });
  const textual = ['text', 'textarea', 'email', 'phone'].includes(def.type);
  const pattern = v.pattern as PatternRule | undefined;
  const [optionsText, setOptionsText] = useState((def.options ?? []).join('\n'));
  return (
    <fieldset disabled={!editable} className="min-w-0">
      <Section title="Field" aside={editable && <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={onRemove}>Remove</Button>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Label" error={e('label')}>{(f) => <Input {...f} value={def.label} maxLength={60} onChange={(ev) => onChange({ label: ev.target.value, ...(def._new ? { key: slug(ev.target.value) } : {}) })} />}</Field>
          <Field label="Type" error={e('type')}>{(f) => (
            <Select {...f} value={def.type} onChange={(ev) => onChange({ type: ev.target.value })}>
              {types.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
            </Select>
          )}</Field>
          <Field label="Key" error={e('key')} hint={def._new ? 'Used in exports and invoice templates. Fixed once saved.' : 'Fixed: stored values use this key.'} className="col-span-2">
            {(f) => <Input {...f} className="font-mono" value={def.key} disabled={!def._new} maxLength={40} onChange={(ev) => onChange({ key: ev.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} />}
          </Field>
          <Field label="Help text" optional error={e('helpText')} className="col-span-2">{(f) => <Input {...f} value={def.helpText ?? ''} maxLength={200} onChange={(ev) => onChange({ helpText: ev.target.value })} placeholder="Shown under the input" />}</Field>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Checkbox label="Required" checked={def.required ?? false} onChange={(ev) => onChange({ required: ev.target.checked })} />
          {entity && (entity === 'sales_invoice' || entity === 'customer') && <Checkbox label="Print on invoices" description="Shown on printed bills (any template can also pick it)" checked={def.printOnInvoice ?? false} onChange={(ev) => onChange({ printOnInvoice: ev.target.checked })} />}
          {entity && LIST_ENTITIES.includes(entity) && <Checkbox label="Show in list" description="Adds a column to the list screen" checked={def.showInList ?? false} onChange={(ev) => onChange({ showInList: ev.target.checked })} />}
        </div>
      </Section>
      {(def.type === 'dropdown' || def.type === 'multiselect') && (
        <Section title="Options">
          <Field label="One option per line" error={e('options')} hint={`${def.options?.length ?? 0} of 50`}>
            {(f) => <textarea id={f.id} aria-describedby={f["aria-describedby"]} aria-invalid={f.invalid || undefined} rows={5} value={optionsText} className="w-full rounded-control border border-line-strong bg-solid/90 px-3 py-2 text-[13px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none"
              onChange={(ev) => (setOptionsText(ev.target.value), onChange({ options: ev.target.value.split('\n').map((s) => s.trim()).filter(Boolean) }))} />}
          </Field>
        </Section>
      )}
      {(def.type === 'number' || textual) && (
        <Section title="Validation">
          {def.type === 'number' ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Minimum" optional error={e('validation.min')}>{(f) => <Input {...f} type="number" value={v.min ?? ''} onChange={(ev) => setV({ min: ev.target.value === '' ? undefined : Number(ev.target.value) })} />}</Field>
              <Field label="Maximum" optional error={e('validation.max')}>{(f) => <Input {...f} type="number" value={v.max ?? ''} onChange={(ev) => setV({ max: ev.target.value === '' ? undefined : Number(ev.target.value) })} />}</Field>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Min length" optional error={e('validation.minLength')}>{(f) => <Input {...f} type="number" min={0} value={v.minLength ?? ''} onChange={(ev) => setV({ minLength: ev.target.value === '' ? undefined : Number(ev.target.value) })} />}</Field>
                <Field label="Max length" optional error={e('validation.maxLength')}>{(f) => <Input {...f} type="number" min={1} value={v.maxLength ?? ''} onChange={(ev) => setV({ maxLength: ev.target.value === '' ? undefined : Number(ev.target.value) })} />}</Field>
              </div>
              <Field label="Format" optional error={e('validation.pattern')} hint={pattern?.kind === 'custom' ? 'Up to 100 characters. Nested repeats and back-references are refused to keep checks fast.' : undefined}>
                {(f) => (
                  <Select {...f} value={pattern ? (pattern.kind === 'preset' ? pattern.preset : '__custom') : ''}
                    onChange={(ev) => setV({ pattern: ev.target.value === '' ? undefined : ev.target.value === '__custom' ? { kind: 'custom', regex: '', message: '' } : ({ kind: 'preset', preset: ev.target.value } as PatternRule) })}>
                    <option value="">Any text</option>
                    {catalog.patterns.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                    <option value="__custom">Custom pattern…</option>
                  </Select>
                )}
              </Field>
              {pattern?.kind === 'custom' && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Pattern" error={e('validation.pattern.regex')}>{(f) => <Input {...f} className="font-mono" maxLength={100} value={pattern.regex} onChange={(ev) => setV({ pattern: { ...pattern, regex: ev.target.value } })} placeholder="^[A-Z]{3}-\d{4}$" />}</Field>
                  <Field label="Message when it does not match" optional error={e('validation.pattern.message')}>{(f) => <Input {...f} maxLength={120} value={pattern.message ?? ''} onChange={(ev) => setV({ pattern: { ...pattern, message: ev.target.value } })} />}</Field>
                </div>
              )}
            </>
          )}
        </Section>
      )}
      {extra}
    </fieldset>
  );
}
