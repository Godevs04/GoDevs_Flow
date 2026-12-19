import { cn as clsx } from '../../../lib/cn';
import { Check } from 'lucide-react';
import { formatCustomValue, type CustomEntity, type CustomFieldDef } from '@godevsflow/shared/customization';
import { Field, Input, Meta, Panel, Select, Td, Th } from '../../../ui';
import { useCustomFieldDefs } from './api';

/** The shape shared by custom fields and form fields, as far as rendering an input goes. */
export interface InputDef {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  helpText?: string;
  options?: string[];
  validation?: { min?: number; max?: number; minLength?: number; maxLength?: number };
}

/** One input for a configured field. Controlled; emits typed values (numbers, booleans, arrays). */
export function FieldInput({ def, value, onChange, id, invalid, describedBy }: { def: InputDef; value: unknown; onChange: (v: unknown) => void; id: string; invalid?: boolean; describedBy?: string }) {
  const common = { id, invalid, 'aria-describedby': describedBy, 'aria-required': def.required || undefined } as const;
  switch (def.type) {
    case 'number':
      return <Input {...common} type="number" inputMode="decimal" min={def.validation?.min} max={def.validation?.max} value={value === undefined || value === null ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />;
    case 'date':
      return <Input {...common} type="date" value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || undefined)} />;
    case 'dropdown':
      return (
        <Select {...common} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || undefined)}>
          <option value="">{def.required ? 'Choose…' : '—'}</option>
          {def.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </Select>
      );
    case 'multiselect': {
      const arr = Array.isArray(value) ? (value as string[]) : [];
      return (
        <div id={id} role="group" aria-describedby={describedBy} className={clsx('flex flex-wrap gap-1.5 rounded-control border bg-solid/90 p-1.5', invalid ? 'border-danger' : 'border-line-strong')}>
          {def.options?.map((o) => {
            const on = arr.includes(o);
            return (
              <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? arr.filter((x) => x !== o) : [...arr, o])}
                className={clsx('inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12.5px] transition-colors', on ? 'border-brand/40 bg-brand-soft font-medium text-brand' : 'border-line-strong text-ink-2 hover:border-brand/40')}>
                {on && <Check className="size-3" />} {o}
              </button>
            );
          })}
        </div>
      );
    }
    case 'checkbox':
      return (
        <label className="flex h-9 cursor-pointer items-center gap-2 text-[13px]">
          <input id={id} type="checkbox" aria-describedby={describedBy} className="size-4 accent-brand" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
          <span className="text-ink-2">{value === true ? 'Yes' : 'No'}</span>
        </label>
      );
    case 'textarea':
      return <textarea id={id} aria-invalid={invalid || undefined} aria-describedby={describedBy} rows={3} maxLength={def.validation?.maxLength ?? 2000} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)}
        className={clsx('w-full rounded-control border bg-solid/90 px-3 py-2 focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none', invalid ? 'border-danger' : 'border-line-strong')} />;
    default:
      return <Input {...common} type={def.type === 'email' ? 'email' : def.type === 'phone' ? 'tel' : 'text'} maxLength={def.validation?.maxLength ?? 200} value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''} onChange={(e) => onChange(e.target.value)} />;
  }
}

/** A labelled field wired to the UI kit's `Field` (label, hint, inline server error). */
export function ConfiguredField({ def, value, onChange, error, className }: { def: InputDef; value: unknown; onChange: (v: unknown) => void; error?: string; className?: string }) {
  return (
    <Field label={def.label} optional={!def.required} hint={def.helpText} error={error} className={className}>
      {(f) => <FieldInput def={def} value={value} onChange={onChange} id={f.id} invalid={f.invalid} describedBy={f['aria-describedby']} />}
    </Field>
  );
}

/**
 * Renders an entity's org-defined custom fields inside its create/edit form.
 * Server errors arrive as `custom.<key>` (or the bare key when a page strips prefixes).
 */
export function CustomFieldsEditor({ entity, value, onChange, errors = {}, className }: { entity: CustomEntity; value: Record<string, unknown> | undefined; onChange: (v: Record<string, unknown>) => void; errors?: Record<string, string>; className?: string }) {
  const defs = useCustomFieldDefs(entity);
  if (!defs.data?.length) return null;
  const v = value ?? {};
  return (
    <fieldset className={clsx('col-span-2 grid grid-cols-2 gap-x-4 gap-y-3.5 rounded-[12px] border border-dashed border-line-strong p-3', className)}>
      <legend className="px-1 text-[11.5px] font-semibold tracking-[0.04em] text-ink-3 uppercase">More details</legend>
      {defs.data.map((d) => (
        <ConfiguredField key={d.key} def={d} className={d.type === 'multiselect' ? 'col-span-2' : undefined} value={v[d.key]} error={errors[`custom.${d.key}`] ?? errors[d.key]}
          onChange={(x) => onChange({ ...v, [d.key]: x })} />
      ))}
    </fieldset>
  );
}

/** Read-only custom field values for a record's detail view. Hidden when the org has no custom fields. */
export function CustomFieldsPanel({ entity, values, title = 'More details', className }: { entity: CustomEntity; values?: Record<string, unknown> | null; title?: string; className?: string }) {
  const defs = useCustomFieldDefs(entity);
  if (!defs.data?.length) return null;
  return (
    <Panel title={title} className={className}>
      <Meta items={defs.data.map((d) => [d.label, <span key={d.key} className={values?.[d.key] === undefined ? 'text-ink-3' : undefined}>{formatCustomValue(d, values?.[d.key])}</span>])} />
    </Panel>
  );
}

/**
 * Columns for custom fields marked "Show in list". Use `useListFields` once per list, then render
 * `<CustomListHeads>` in the header row and `<CustomListCells>` in each body row.
 */
export function useListFields(entity: CustomEntity) {
  const defs = useCustomFieldDefs(entity);
  return (defs.data ?? []).filter((d) => d.showInList).slice(0, 4);
}

export function CustomListHeads({ defs }: { defs: CustomFieldDef[] }) {
  return <>{defs.map((d) => <Th key={d.key}>{d.label}</Th>)}</>;
}

export function CustomListCells({ defs, values }: { defs: CustomFieldDef[]; values?: Record<string, unknown> | null }) {
  return <>{defs.map((d) => <Td key={d.key} className={values?.[d.key] === undefined ? 'text-ink-3' : 'text-ink-2'}>{formatCustomValue(d, values?.[d.key])}</Td>)}</>;
}
