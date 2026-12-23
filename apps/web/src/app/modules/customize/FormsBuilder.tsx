import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Eye, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { FORM_FIELD_TYPES, visibleFormFields, type FormConfig, type FormFieldDef } from '@godevsflow/shared/customization';
import { tenantApi } from '../../../lib/api';
import { cn as clsx } from '../../../lib/cn';
import { useCan } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, EmptyState, Field, Input, Select, toast } from '../../../ui';
import { useCatalog, useConfigList, useSaveConfig, type Catalog, type ConfigDoc } from './api';
import { ConfiguredField } from './CustomFields';
import { FieldInspector, FieldsSummary, TYPE_LABEL } from './FieldsBuilder';
import { HistoryDrawer, ListItem, ListPane, SaveBar, Section, errorAt, fieldErrors, slug, useReorder } from './kit';

type FDef = FormFieldDef & { _new?: boolean };

export function FormsBuilder() {
  const can = useCan();
  const catalog = useCatalog();
  const list = useConfigList<FormConfig>('forms');
  const [key, setKey] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [draftNew, setDraftNew] = useState<{ key: string; data: FormConfig } | null>(null);
  const items = list.data?.items ?? [];
  const current = draftNew && key === draftNew.key ? undefined : items.find((c) => c.key === key) ?? (key === null ? items[0] : undefined);
  const activeKey = draftNew && key === draftNew.key ? draftNew.key : current?.key;
  return (
    <div className="grid min-h-[560px] grid-cols-[230px_1fr]">
      <ListPane title="Forms" action={can('core.customization.configure') && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setCreating(true)}>New</Button>}>
        {draftNew && <ListItem active={activeKey === draftNew.key} onClick={() => setKey(draftNew.key)} title={draftNew.data.name} meta="Not saved yet" badge={<Badge tone="warning">Draft</Badge>} />}
        {items.map((c) => (
          <ListItem key={c.key} active={activeKey === c.key} onClick={() => setKey(c.key)} title={c.data.name} meta={`${c.data.fields.length} fields · v${c.version}`} badge={c.status === 'archived' ? <Badge>Archived</Badge> : c.data.active === false ? <Badge tone="warning">Off</Badge> : undefined} />
        ))}
        {!items.length && !draftNew && <li className="px-2.5 py-3 text-[12.5px] text-ink-3">No forms yet.</li>}
      </ListPane>
      {catalog.data && (activeKey ? (
        <FormEditor key={`${activeKey}-${current?.version ?? 0}`} formKey={activeKey} saved={current} initialData={draftNew?.key === activeKey ? draftNew.data : undefined} catalog={catalog.data} onSaved={() => setDraftNew(null)} />
      ) : (
        <EmptyState title="Build your own forms" body="Site inspections, customer feedback, delivery checklists — staff fill them in under Forms, and you can export the answers as CSV." action={can('core.customization.configure') ? <Button variant="primary" size="sm" icon={<Plus className="size-3.5" />} onClick={() => setCreating(true)}>New form</Button> : undefined} />
      ))}
      <NewFormDialog open={creating} onClose={() => setCreating(false)} taken={new Set(items.map((i) => i.key))} onCreate={(k, name) => {
        setDraftNew({ key: k, data: { name, active: true, fields: [{ key: 'name', label: 'Your name', type: 'text', required: true }] as FormFieldDef[] } });
        setKey(k);
        setCreating(false);
      }} />
    </div>
  );
}

function NewFormDialog({ open, onClose, onCreate, taken }: { open: boolean; onClose: () => void; onCreate: (key: string, name: string) => void; taken: Set<string> }) {
  const [name, setName] = useState('');
  const key = slug(name, '-').replace(/^f(\d)/, 'form-$1');
  const clash = taken.has(key);
  return (
    <Dialog open={open} onClose={onClose} title="New form" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!name.trim() || clash || key.length < 2} onClick={() => (onCreate(key, name.trim()), setName(''))}>Create</Button></>}>
      <Field label="Form name" hint={clash ? undefined : `Address: /app/forms/${key || '…'}`} error={clash ? 'A form with this name already exists' : undefined}>{(f) => <Input {...f} autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Site inspection" />}</Field>
    </Dialog>
  );
}

function FormEditor({ formKey, saved, initialData, catalog, onSaved }: { formKey: string; saved?: ConfigDoc<FormConfig>; initialData?: FormConfig; catalog: Catalog; onSaved: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const editable = can('core.customization.configure') && saved?.status !== 'archived';
  const initial = useMemo(() => (saved?.data ?? initialData)!, [saved, initialData]);
  const [form, setForm] = useState<FormConfig>(initial);
  const [sel, setSel] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [history, setHistory] = useState(false);
  const [preview, setPreview] = useState(false);
  const save = useSaveConfig<FormConfig>('forms');
  const fields = form.fields as FDef[];
  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || !saved;
  const setFields = (next: FDef[]) => setForm((f) => ({ ...f, fields: next }));
  const reorder = useReorder(fields, (next) => (setFields(next), setSel(next.indexOf(fields[sel]!))));
  const f = fields[sel];
  const archive = useMutation({
    mutationFn: (op: 'archive' | 'restore') => tenantApi.post(`/customization/forms/${formKey}/${op}`),
    onSuccess: (_r, op) => (toast.success(op === 'archive' ? 'Form archived — staff can no longer fill it in' : 'Form restored'), qc.invalidateQueries({ queryKey: ['customization', 'forms'] })),
    onError: (e) => toast.error(e),
  });
  const onSave = (note: string) =>
    save.mutate({ key: formKey, data: { ...form, fields: fields.map(({ _new, ...d }) => d) as FormFieldDef[] }, expectedVersion: saved?.version ?? 0, note }, {
      onSuccess: (r) => (toast.success(`“${form.name}” saved as v${r.version}`), setErrors({}), onSaved()),
      onError: (e) => (setErrors(fieldErrors(e)), toast.error(e)),
    });
  const add = () => {
    const n = fields.length + 1;
    setFields([...fields, { key: `question_${n}`, label: `Question ${n}`, type: 'text', required: false, _new: true } as FDef]);
    setSel(fields.length);
  };

  return (
    <div className="flex min-w-0 flex-col">
      <div className="grid flex-1 grid-cols-[minmax(270px,1fr)_minmax(330px,1.2fr)]">
        <div className="flex min-w-0 flex-col border-r border-line">
          <fieldset disabled={!editable} className="grid grid-cols-2 gap-3 border-b border-line p-3">
            <Field label="Form name" error={errors.name}>{(p) => <Input {...p} value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
            <Field label="Submit button" optional error={errors.submitLabel}>{(p) => <Input {...p} value={form.submitLabel ?? ''} maxLength={30} placeholder="Submit" onChange={(e) => setForm({ ...form, submitLabel: e.target.value || undefined })} />}</Field>
            <Field label="Description" optional error={errors.description} className="col-span-2">{(p) => <Input {...p} value={form.description ?? ''} maxLength={300} onChange={(e) => setForm({ ...form, description: e.target.value || undefined })} />}</Field>
            <Checkbox label="Accepting submissions" checked={form.active !== false} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
          </fieldset>
          <div className="flex h-11 items-center justify-between border-b border-line px-3">
            <h2 className="text-[13px] font-semibold">Fields <span className="font-normal text-ink-3">({fields.length})</span></h2>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" icon={<Eye className="size-3.5" />} onClick={() => setPreview(true)}>Preview</Button>
              {editable && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={add} disabled={fields.length >= 60}>Add field</Button>}
            </span>
          </div>
          {errors.fields && <p className="px-3 pt-2 text-[12px] text-danger">{errors.fields}</p>}
          <ul data-reorder-list className="flex-1 space-y-0.5 overflow-y-auto p-1.5" aria-label="Form fields, in order">
            {fields.map((d, i) => (
              <li key={i} {...(editable ? reorder.rowProps(i) : {})} className={clsx('flex items-center gap-1 rounded-control pr-2 data-[dragging]:opacity-40 data-[over]:ring-2 data-[over]:ring-brand/40', sel === i ? 'bg-brand-soft' : 'hover:bg-sunken', errorAt(errors, `fields.${i}`) && 'ring-1 ring-danger/50')}>
                {editable ? reorder.grip(i, d.label) : <span className="w-2" />}
                <button onClick={() => setSel(i)} aria-current={sel === i || undefined} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{d.label}{d.required && <span className="text-danger"> *</span>}</span>
                    {d.showIf && <span className="block truncate text-2xs text-violet">shows when {fields.find((x) => x.key === d.showIf!.field)?.label ?? d.showIf.field} = {String(d.showIf.equals)}</span>}
                  </span>
                  <Badge>{TYPE_LABEL[d.type]}</Badge>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0 overflow-y-auto">
          {f ? (
            <FieldInspector key={sel} def={f} index={sel} editable={editable} errors={errors} catalog={catalog} types={FORM_FIELD_TYPES}
              onChange={(p) => setFields(fields.map((x, i) => (i === sel ? ({ ...x, ...p } as FDef) : x)))} onRemove={() => (setFields(fields.filter((_, i) => i !== sel)), setSel(Math.max(0, sel - 1)))}
              extra={<ShowIfSection def={f} index={sel} fields={fields} errors={errors} editable={editable} onChange={(showIf) => setFields(fields.map((x, i) => (i === sel ? { ...x, showIf } : x)))} />} />
          ) : <p className="p-6 text-[13px] text-ink-3">Add a field to start.</p>}
        </div>
      </div>
      <SaveBar version={saved?.version} updatedAt={saved?.updatedAt} updatedByName={saved?.updatedByName} dirty={dirty} saving={save.isPending} onSave={onSave} onDiscard={() => (setForm(initial), setErrors({}))} onHistory={() => setHistory(true)}
        extra={saved && (
          <span className="flex items-center gap-1">
            <Link to={`/app/forms/${formKey}`} className="text-[12.5px] font-medium text-brand hover:underline">Open form</Link>
            {can('core.customization.configure') && (saved.status === 'archived'
              ? <Button size="sm" variant="ghost" icon={<ArchiveRestore className="size-3.5" />} loading={archive.isPending} onClick={() => archive.mutate('restore')}>Restore</Button>
              : <Button size="sm" variant="ghost" icon={<Archive className="size-3.5" />} loading={archive.isPending} onClick={() => archive.mutate('archive')}>Archive</Button>)}
          </span>
        )} />
      <HistoryDrawer<FormConfig> kind="forms" configKey={formKey} title={form.name} open={history} onClose={() => setHistory(false)} describe={(d) => <><p className="mb-2 font-medium">{d.name}</p><FieldsSummary fields={d.fields} /></>} />
      <FormPreview open={preview} onClose={() => setPreview(false)} form={{ ...form, fields }} />
    </div>
  );
}

function ShowIfSection({ def, index, fields, errors, editable, onChange }: { def: FDef; index: number; fields: FDef[]; errors: Record<string, string>; editable: boolean; onChange: (s: FDef['showIf']) => void }) {
  const above = fields.slice(0, index).filter((f) => f.type !== 'multiselect' && f.type !== 'textarea');
  const dep = above.find((f) => f.key === def.showIf?.field);
  return (
    <Section title="Show this field">
      <fieldset disabled={!editable} className="grid grid-cols-2 gap-3">
        <Field label="When" error={errors[`fields.${index}.showIf.field`] ?? errors[`fields.${index}.showIf`]}>{(p) => (
          <Select {...p} value={def.showIf?.field ?? ''} onChange={(e) => {
            const d = above.find((f) => f.key === e.target.value);
            onChange(d ? { field: d.key, equals: d.type === 'checkbox' ? true : d.options?.[0] ?? '' } : undefined);
          }}>
            <option value="">Always</option>
            {above.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </Select>
        )}</Field>
        {dep && (
          <Field label="Equals" error={errors[`fields.${index}.showIf.equals`]}>{(p) => dep.type === 'checkbox' ? (
            <Select {...p} value={String(def.showIf!.equals)} onChange={(e) => onChange({ field: dep.key, equals: e.target.value === 'true' })}><option value="true">Ticked</option><option value="false">Not ticked</option></Select>
          ) : dep.options?.length ? (
            <Select {...p} value={String(def.showIf!.equals)} onChange={(e) => onChange({ field: dep.key, equals: e.target.value })}>{dep.options.map((o) => <option key={o}>{o}</option>)}</Select>
          ) : (
            <Input {...p} value={String(def.showIf!.equals)} onChange={(e) => onChange({ field: dep.key, equals: dep.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value })} />
          )}</Field>
        )}
      </fieldset>
      {!above.length && <p className="text-[12px] text-ink-3">Conditions can only depend on a field above this one.</p>}
    </Section>
  );
}

function FormPreview({ open, onClose, form }: { open: boolean; onClose: () => void; form: FormConfig }) {
  const [values, setValues] = useState<Record<string, unknown>>({});
  const visible = visibleFormFields(form.fields, values);
  return (
    <Dialog open={open} onClose={onClose} wide title={`Preview — ${form.name}`} footer={<Button onClick={onClose}>Close</Button>}>
      {form.description && <p className="mb-3 text-[13px]">{form.description}</p>}
      <div className="grid gap-3">{visible.map((d) => <ConfiguredField key={d.key} def={d} value={values[d.key]} onChange={(v) => setValues((s) => ({ ...s, [d.key]: v }))} />)}</div>
      <p className="mt-3 text-[12px] text-ink-3">Preview only — nothing is submitted. Conditional fields appear as you answer.</p>
    </Dialog>
  );
}
