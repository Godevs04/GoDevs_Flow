/**
 * No-code customisation engine: declarative, validated configuration only.
 *
 * Nothing here executes customer-supplied code or database queries. Custom fields, forms,
 * workflow conditions, dashboards, navigation and notification rules are plain data checked by
 * Zod; conditions are a small expression tree evaluated by `evaluateCondition` (no eval), and
 * regular expressions are either chosen from a fixed preset list or length-limited and screened
 * for ReDoS-prone constructs.
 */
import { z } from 'zod';

// ------------------------------------------------------------------ shared pieces

export const CONFIG_KINDS = ['fields', 'forms', 'workflows', 'dashboard', 'navigation', 'notifications'] as const;
export type ConfigKind = (typeof CONFIG_KINDS)[number];

const keySchema = z.string().trim().regex(/^[a-z][a-z0-9_]{1,39}$/, 'Use 2–40 lowercase letters, digits or _ and start with a letter');
const label = (max = 80) => z.string().trim().min(1, 'Required').max(max);

/** Validation patterns customers can pick without writing a regex. */
export const PATTERN_PRESETS = {
  digits: { label: 'Digits only', source: '^\\d+$' },
  letters: { label: 'Letters and spaces', source: '^[A-Za-z ]+$' },
  alnum: { label: 'Letters and digits', source: '^[A-Za-z0-9]+$' },
  pincode: { label: 'Indian PIN code (6 digits)', source: '^[1-9]\\d{5}$' },
  mobile_in: { label: 'Indian mobile (10 digits)', source: '^[6-9]\\d{9}$' },
  email: { label: 'Email address', source: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$' },
  gstin: { label: 'GSTIN', source: '^\\d{2}[A-Z]{5}\\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' },
  pan: { label: 'PAN', source: '^[A-Z]{5}\\d{4}[A-Z]$' },
  ifsc: { label: 'IFSC', source: '^[A-Z]{4}0[A-Z0-9]{6}$' },
  vehicle_in: { label: 'Vehicle registration (TN 37 AB 1234)', source: '^[A-Z]{2} ?\\d{1,2} ?[A-Z]{0,3} ?\\d{1,4}$' },
} as const;
export type PatternPreset = keyof typeof PATTERN_PRESETS;

export const MAX_CUSTOM_REGEX = 100;

/**
 * Screens a customer regex for catastrophic-backtracking constructs. Deliberately conservative:
 * no backreferences, no lookaround, no quantified groups that themselves contain a quantifier or
 * an alternation (`(a+)+`, `(a|aa)*`), no nested groups and a bounded length. The value tested is
 * also length-limited by the field's maxLength (default 200).
 */
export function regexProblem(source: string): string | null {
  if (!source) return 'Enter a pattern';
  if (source.length > MAX_CUSTOM_REGEX) return `Keep the pattern under ${MAX_CUSTOM_REGEX} characters`;
  if (/\\[1-9]|\\k</.test(source)) return 'Back-references are not allowed';
  if (/\(\?/.test(source)) return 'Look-arounds and special groups are not allowed';
  // strip escaped chars and character classes, then inspect groups
  const flat = source.replace(/\\./g, 'x').replace(/\[[^\]]*\]/g, 'x');
  let depth = 0;
  for (const ch of flat) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth > 1) return 'Nested groups are not allowed';
  }
  const groups = flat.matchAll(/\(([^()]*)\)\s*([*+?]|\{\d*,?\d*\})?/g);
  for (const g of groups) {
    const inner = g[1] ?? '';
    const quantified = Boolean(g[2]) && g[2] !== '?';
    if (quantified && (/[*+?]|\{\d*,?\d*\}/.test(inner) || inner.includes('|'))) return 'A repeated group cannot itself repeat or alternate (risk of very slow matching)';
  }
  try {
    new RegExp(source);
  } catch {
    return 'This is not a valid pattern';
  }
  return null;
}

const patternSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('preset'), preset: z.enum(Object.keys(PATTERN_PRESETS) as [PatternPreset, ...PatternPreset[]]), message: z.string().trim().max(120).optional() }),
  z.object({ kind: z.literal('custom'), regex: z.string().max(MAX_CUSTOM_REGEX), message: z.string().trim().max(120).optional() }).superRefine((v, ctx) => {
    const p = regexProblem(v.regex);
    if (p) ctx.addIssue({ code: 'custom', message: p, path: ['regex'] });
  }),
]);
export type PatternRule = z.infer<typeof patternSchema>;

export function patternSource(p: PatternRule): string {
  return p.kind === 'preset' ? PATTERN_PRESETS[p.preset].source : p.regex;
}

// ------------------------------------------------------------------ custom fields

export const CUSTOM_FIELD_ENTITIES = {
  customer: { label: 'Customers', view: 'crm.customer.view', edit: 'crm.customer.edit' },
  supplier: { label: 'Suppliers', view: 'purchasing.supplier.view', edit: 'purchasing.supplier.edit' },
  product: { label: 'Products', view: 'catalog.product.view', edit: 'catalog.product.edit' },
  employee: { label: 'Employees', view: 'hrm.employee.view', edit: 'hrm.employee.edit' },
  sales_invoice: { label: 'Sales invoices', view: 'pos.sale.view', edit: 'pos.sale.create' },
} as const;
export type CustomEntity = keyof typeof CUSTOM_FIELD_ENTITIES;
export const CUSTOM_ENTITY_KEYS = Object.keys(CUSTOM_FIELD_ENTITIES) as CustomEntity[];

export const FIELD_TYPES = ['text', 'number', 'date', 'dropdown', 'multiselect', 'checkbox'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

const optionsSchema = z.array(z.string().trim().min(1).max(60)).max(50);

const fieldBase = {
  key: keySchema,
  label: label(60),
  required: z.boolean().default(false),
  helpText: z.string().trim().max(200).optional(),
  options: optionsSchema.optional(),
  validation: z.object({
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    minLength: z.number().int().min(0).max(2000).optional(),
    maxLength: z.number().int().min(1).max(2000).optional(),
    pattern: patternSchema.optional(),
  }).optional(),
};

function refineField(f: { type: string; options?: string[]; validation?: { min?: number; max?: number; minLength?: number; maxLength?: number; pattern?: unknown } }, ctx: z.RefinementCtx) {
  if ((f.type === 'dropdown' || f.type === 'multiselect') && !(f.options?.length)) ctx.addIssue({ code: 'custom', message: 'Add at least one option', path: ['options'] });
  if (f.options && new Set(f.options.map((o) => o.toLowerCase())).size !== f.options.length) ctx.addIssue({ code: 'custom', message: 'Options must be unique', path: ['options'] });
  const v = f.validation;
  if (v?.min !== undefined && v.max !== undefined && v.min > v.max) ctx.addIssue({ code: 'custom', message: 'Minimum is above maximum', path: ['validation', 'min'] });
  if (v?.minLength !== undefined && v.maxLength !== undefined && v.minLength > v.maxLength) ctx.addIssue({ code: 'custom', message: 'Minimum length is above maximum length', path: ['validation', 'minLength'] });
  if (v?.pattern && f.type !== 'text' && f.type !== 'email' && f.type !== 'phone' && f.type !== 'textarea') ctx.addIssue({ code: 'custom', message: 'Patterns apply to text fields only', path: ['validation', 'pattern'] });
}

export const customFieldSchema = z.object({
  ...fieldBase,
  type: z.enum(FIELD_TYPES),
  printOnInvoice: z.boolean().default(false),
  showInList: z.boolean().default(false),
}).superRefine(refineField);
export type CustomFieldDef = z.infer<typeof customFieldSchema>;

function uniqueKeys<T extends { key: string }>(items: T[], ctx: z.RefinementCtx, path: string) {
  const seen = new Set<string>();
  items.forEach((f, i) => {
    if (seen.has(f.key)) ctx.addIssue({ code: 'custom', message: `Duplicate key "${f.key}"`, path: [path, i, 'key'] });
    seen.add(f.key);
  });
}

export const fieldsConfigSchema = z.object({ fields: z.array(customFieldSchema).max(40, 'At most 40 custom fields per record type') }).superRefine((c, ctx) => uniqueKeys(c.fields, ctx, 'fields'));
export type FieldsConfig = z.infer<typeof fieldsConfigSchema>;

export type CustomValue = string | number | boolean | string[];

function checkText(f: { label: string; validation?: CustomFieldDef['validation'] }, s: string): string | null {
  const v = f.validation;
  const max = v?.maxLength ?? 200;
  if (s.length > max) return `At most ${max} characters`;
  if (v?.minLength !== undefined && s.length < v.minLength) return `At least ${v.minLength} characters`;
  if (v?.pattern) {
    const re = new RegExp(patternSource(v.pattern));
    if (!re.test(s)) return v.pattern.message || (v.pattern.kind === 'preset' ? `Must be: ${PATTERN_PRESETS[v.pattern.preset].label}` : 'Not in the expected format');
  }
  return null;
}

/** Validates and normalises one value. Returns `undefined` for "empty". */
export function checkFieldValue(f: { type: string; label: string; options?: string[]; validation?: CustomFieldDef['validation'] }, raw: unknown): { value?: CustomValue; error?: string } {
  const empty = raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0);
  if (empty) return {};
  const v = f.validation;
  switch (f.type) {
    case 'text': case 'textarea': case 'email': case 'phone': {
      if (typeof raw !== 'string' && typeof raw !== 'number') return { error: 'Enter text' };
      const s = String(raw).trim();
      if (!s) return {};
      if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return { error: 'Enter a valid email' };
      if (f.type === 'phone' && !/^[+\d][\d\s-]{6,15}$/.test(s)) return { error: 'Enter a valid phone number' };
      const e = checkText({ label: f.label, validation: f.type === 'textarea' ? { ...v, maxLength: v?.maxLength ?? 2000 } : v }, s);
      return e ? { error: e } : { value: s };
    }
    case 'number': {
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
      if (!Number.isFinite(n)) return { error: 'Enter a number' };
      if (v?.min !== undefined && n < v.min) return { error: `Must be at least ${v.min}` };
      if (v?.max !== undefined && n > v.max) return { error: `Must be at most ${v.max}` };
      return { value: n };
    }
    case 'date': {
      if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || isNaN(Date.parse(`${raw}T00:00:00Z`))) return { error: 'Use a date (YYYY-MM-DD)' };
      return { value: raw };
    }
    case 'dropdown': {
      if (typeof raw !== 'string' || !f.options?.includes(raw)) return { error: 'Choose one of the listed options' };
      return { value: raw };
    }
    case 'multiselect': {
      const arr = Array.isArray(raw) ? raw : [raw];
      if (arr.some((x) => typeof x !== 'string' || !f.options?.includes(x))) return { error: 'Choose from the listed options' };
      const uniq = [...new Set(arr as string[])];
      if (v?.min !== undefined && uniq.length < v.min) return { error: `Choose at least ${v.min}` };
      if (v?.max !== undefined && uniq.length > v.max) return { error: `Choose at most ${v.max}` };
      return { value: uniq };
    }
    case 'checkbox': {
      if (typeof raw !== 'boolean') return { error: 'Must be yes or no' };
      return { value: raw };
    }
    default:
      return { error: 'Unsupported field' };
  }
}

/**
 * Validates a `custom` map against the org's field definitions. Unknown keys are refused.
 * On update (`existing` given) required fields are checked against the merged result so older
 * records stay editable until someone touches their custom values.
 */
export function validateCustomValues(defs: readonly CustomFieldDef[], input: unknown, opts: { existing?: Record<string, unknown> | null; partial?: boolean } = {}): { values: Record<string, CustomValue>; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const values: Record<string, CustomValue> = {};
  if (input !== undefined && input !== null && (typeof input !== 'object' || Array.isArray(input))) return { values, errors: { custom: 'Custom fields must be an object' } };
  const raw = (input ?? {}) as Record<string, unknown>;
  const byKey = new Map(defs.map((d) => [d.key, d]));
  for (const k of Object.keys(raw)) if (!byKey.has(k)) errors[k] = 'Unknown field';
  for (const d of defs) {
    const provided = Object.hasOwn(raw, d.key);
    if (opts.partial && !provided) {
      const prev = opts.existing?.[d.key];
      if (prev !== undefined && prev !== null) values[d.key] = prev as CustomValue;
      else if (d.required && input !== undefined) errors[d.key] = `${d.label} is required`;
      continue;
    }
    const r = checkFieldValue(d, raw[d.key]);
    if (r.error) errors[d.key] = r.error;
    else if (r.value !== undefined) values[d.key] = r.value;
    else if (d.required) errors[d.key] = `${d.label} is required`;
  }
  return { values, errors };
}

export function formatCustomValue(f: { type: string }, v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  if (f.type === 'checkbox') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.join(', ');
  if (f.type === 'date' && typeof v === 'string') {
    const d = new Date(`${v}T00:00:00`);
    return isNaN(+d) ? v : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  if (typeof v === 'number') return v.toLocaleString('en-IN');
  return String(v);
}

// ------------------------------------------------------------------ forms

export const FORM_FIELD_TYPES = ['text', 'textarea', 'number', 'date', 'dropdown', 'multiselect', 'checkbox', 'email', 'phone'] as const;
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];

export const formFieldSchema = z.object({
  ...fieldBase,
  type: z.enum(FORM_FIELD_TYPES),
  /** Shown only when another field equals a value. */
  showIf: z.object({ field: keySchema, equals: z.union([z.string().max(60), z.number(), z.boolean()]) }).optional(),
}).superRefine(refineField);
export type FormFieldDef = z.infer<typeof formFieldSchema>;

export const formConfigSchema = z.object({
  name: label(80),
  description: z.string().trim().max(300).optional(),
  submitLabel: z.string().trim().max(30).optional(),
  active: z.boolean().default(true),
  fields: z.array(formFieldSchema).min(1, 'Add at least one field').max(60),
}).superRefine((c, ctx) => {
  uniqueKeys(c.fields, ctx, 'fields');
  c.fields.forEach((f, i) => {
    if (!f.showIf) return;
    const idx = c.fields.findIndex((x) => x.key === f.showIf!.field);
    if (idx === -1) ctx.addIssue({ code: 'custom', message: 'Depends on a field that does not exist', path: ['fields', i, 'showIf', 'field'] });
    else if (idx >= i) ctx.addIssue({ code: 'custom', message: 'Can only depend on a field above it', path: ['fields', i, 'showIf', 'field'] });
  });
});
export type FormConfig = z.infer<typeof formConfigSchema>;

/** Fields visible for the current answers (a hidden field hides its dependants too). */
export function visibleFormFields(fields: readonly FormFieldDef[], values: Record<string, unknown>): FormFieldDef[] {
  const visible = new Set<string>();
  const out: FormFieldDef[] = [];
  for (const f of fields) {
    if (f.showIf) {
      if (!visible.has(f.showIf.field)) continue;
      const v = values[f.showIf.field];
      const match = Array.isArray(v) ? v.includes(f.showIf.equals as string) : v === f.showIf.equals || (typeof f.showIf.equals !== 'string' && String(v) === String(f.showIf.equals));
      if (!match) continue;
    }
    visible.add(f.key);
    out.push(f);
  }
  return out;
}

export function validateFormSubmission(form: Pick<FormConfig, 'fields'>, input: unknown) {
  const raw = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const values: Record<string, CustomValue> = {};
  const byKey = new Set(form.fields.map((f) => f.key));
  for (const k of Object.keys(raw)) if (!byKey.has(k)) errors[k] = 'Unknown field';
  for (const f of visibleFormFields(form.fields, raw)) {
    const r = checkFieldValue(f, raw[f.key]);
    if (r.error) errors[f.key] = r.error;
    else if (r.value !== undefined) values[f.key] = r.value;
    else if (f.required) errors[f.key] = `${f.label} is required`;
  }
  return { values, errors };
}

// ------------------------------------------------------------------ workflow triggers and conditions

export interface TriggerField {
  path: string;
  label: string;
  type: 'money' | 'number' | 'string' | 'enum' | 'boolean';
  options?: string[];
}
export interface TriggerDef {
  label: string;
  module: string;
  entity: string;
  /** Whether "require approval" can block the record (it has an approval step to hold). */
  blockable: boolean;
  fields: TriggerField[];
}

export const TRIGGERS = {
  'purchase_order.created': {
    label: 'Purchase order created', module: 'purchasing', entity: 'purchaseOrder', blockable: true,
    fields: [{ path: 'totalMinor', label: 'Order total', type: 'money' }, { path: 'supplierName', label: 'Supplier', type: 'string' }, { path: 'lineCount', label: 'Number of items', type: 'number' }, { path: 'status', label: 'Status', type: 'enum', options: ['draft', 'pending_approval'] }, { path: 'branchCode', label: 'Branch code', type: 'string' }],
  },
  'purchase_order.submitted': {
    label: 'Purchase order submitted for approval', module: 'purchasing', entity: 'purchaseOrder', blockable: true,
    fields: [{ path: 'totalMinor', label: 'Order total', type: 'money' }, { path: 'supplierName', label: 'Supplier', type: 'string' }, { path: 'lineCount', label: 'Number of items', type: 'number' }, { path: 'branchCode', label: 'Branch code', type: 'string' }],
  },
  'sale.created': {
    label: 'Sale created', module: 'pos', entity: 'salesInvoice', blockable: false,
    fields: [{ path: 'totalMinor', label: 'Bill total', type: 'money' }, { path: 'discountMinor', label: 'Discount', type: 'money' }, { path: 'balanceMinor', label: 'Amount on credit', type: 'money' }, { path: 'customerName', label: 'Customer', type: 'string' }, { path: 'paymentMethod', label: 'Main payment method', type: 'enum', options: ['cash', 'upi', 'card', 'bank', 'credit_note', 'loyalty', 'other', 'credit'] }, { path: 'branchCode', label: 'Branch code', type: 'string' }],
  },
  'sale.voided': {
    label: 'Sale voided', module: 'pos', entity: 'salesInvoice', blockable: false,
    fields: [{ path: 'totalMinor', label: 'Bill total', type: 'money' }, { path: 'reason', label: 'Reason', type: 'string' }, { path: 'customerName', label: 'Customer', type: 'string' }, { path: 'branchCode', label: 'Branch code', type: 'string' }],
  },
  'stock.below_reorder': {
    label: 'Stock fell below reorder level', module: 'inventory', entity: 'product', blockable: false,
    fields: [{ path: 'productName', label: 'Product', type: 'string' }, { path: 'qty', label: 'Quantity left', type: 'number' }, { path: 'reorderLevel', label: 'Reorder level', type: 'number' }, { path: 'category', label: 'Category', type: 'string' }],
  },
  'leave.requested': {
    label: 'Leave requested', module: 'hrm', entity: 'leaveRequest', blockable: true,
    fields: [{ path: 'days', label: 'Days', type: 'number' }, { path: 'type', label: 'Leave type', type: 'enum', options: ['casual', 'sick', 'earned', 'unpaid', 'maternity', 'paternity', 'comp_off'] }, { path: 'employeeName', label: 'Employee', type: 'string' }, { path: 'department', label: 'Department', type: 'string' }],
  },
  'expense.created': {
    label: 'Expense recorded', module: 'accounting', entity: 'expense', blockable: false,
    fields: [{ path: 'amountMinor', label: 'Amount', type: 'money' }, { path: 'payee', label: 'Payee', type: 'string' }, { path: 'accountName', label: 'Expense head', type: 'string' }, { path: 'method', label: 'Paid by', type: 'enum', options: ['cash', 'bank', 'upi', 'card', 'other'] }],
  },
} as const satisfies Record<string, TriggerDef>;
export type TriggerKey = keyof typeof TRIGGERS;
export const TRIGGER_KEYS = Object.keys(TRIGGERS) as TriggerKey[];

export const COMPARE_OPS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in'] as const;
type Scalar = string | number | boolean;
export type Condition =
  | { op: 'and' | 'or'; conditions: Condition[] }
  | { op: (typeof COMPARE_OPS)[number]; field: string; value: Scalar | Scalar[] };

const scalar = z.union([z.string().max(120), z.number().finite(), z.boolean()]);
export const conditionSchema: z.ZodType<Condition> = z.lazy(() => z.union([
  z.object({ op: z.enum(['and', 'or']), conditions: z.array(conditionSchema).min(1).max(10) }),
  z.object({ op: z.enum(COMPARE_OPS), field: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.]{0,59}$/, 'Invalid field'), value: z.union([scalar, z.array(scalar).max(30)]) }),
])) as z.ZodType<Condition>;

function conditionStats(c: Condition, depth = 1): { depth: number; nodes: number } {
  if (c.op === 'and' || c.op === 'or') {
    let d = depth;
    let n = 1;
    for (const x of c.conditions) {
      const s = conditionStats(x, depth + 1);
      d = Math.max(d, s.depth);
      n += s.nodes;
    }
    return { depth: d, nodes: n };
  }
  return { depth, nodes: 1 };
}

function readPath(payload: Record<string, unknown>, path: string): unknown {
  let cur: unknown = payload;
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object' || !Object.hasOwn(cur as object, part)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** Evaluates a structured condition against an event payload. Pure; never evaluates code. */
export function evaluateCondition(c: Condition | undefined | null, payload: Record<string, unknown>): boolean {
  if (!c) return true;
  switch (c.op) {
    case 'and': return c.conditions.every((x) => evaluateCondition(x, payload));
    case 'or': return c.conditions.some((x) => evaluateCondition(x, payload));
    default: {
      const actual = readPath(payload, c.field);
      const v = c.value;
      if (c.op === 'in') return Array.isArray(v) ? v.some((x) => x === actual || (typeof actual === 'string' && typeof x === 'string' && x.toLowerCase() === actual.toLowerCase())) : v === actual;
      if (Array.isArray(v)) return false;
      if (c.op === 'eq' || c.op === 'neq') {
        const same = typeof actual === 'string' && typeof v === 'string' ? actual.toLowerCase() === v.toLowerCase() : actual === v;
        return c.op === 'eq' ? same : !same;
      }
      if (typeof actual !== 'number' || typeof v !== 'number') return false;
      return c.op === 'gt' ? actual > v : c.op === 'gte' ? actual >= v : c.op === 'lt' ? actual < v : actual <= v;
    }
  }
}

export const recipientSchema = z.object({ kind: z.enum(['role', 'user']), id: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Choose a role or user') });
export type Recipient = z.infer<typeof recipientSchema>;

export const workflowActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('require_approval'), approver: recipientSchema, note: z.string().trim().max(200).optional() }),
  z.object({ type: z.literal('notify'), to: z.array(recipientSchema).min(1).max(10), message: z.string().trim().min(1).max(300), channels: z.array(z.enum(['in_app', 'email', 'whatsapp'])).min(1).default(['in_app']) }),
  z.object({ type: z.literal('assign'), to: recipientSchema.refine((r) => r.kind === 'user', 'Assign to a person'), note: z.string().trim().max(200).optional() }),
  z.object({ type: z.literal('escalate'), afterHours: z.number().int().min(1).max(720), to: recipientSchema }),
]);
export type WorkflowAction = z.infer<typeof workflowActionSchema>;

export const workflowConfigSchema = z.object({
  name: label(80),
  description: z.string().trim().max(300).optional(),
  enabled: z.boolean().default(true),
  trigger: z.enum(TRIGGER_KEYS as [TriggerKey, ...TriggerKey[]]),
  condition: conditionSchema.optional().nullable(),
  actions: z.array(workflowActionSchema).min(1, 'Add at least one action').max(8),
}).superRefine((w, ctx) => {
  const t = TRIGGERS[w.trigger];
  if (w.condition) {
    const s = conditionStats(w.condition);
    if (s.depth > 4) ctx.addIssue({ code: 'custom', message: 'Conditions can be nested at most 4 levels', path: ['condition'] });
    if (s.nodes > 30) ctx.addIssue({ code: 'custom', message: 'At most 30 condition rules', path: ['condition'] });
    const known = new Set<string>((t.fields as readonly TriggerField[]).map((f) => f.path));
    const walk = (c: Condition, path: (string | number)[]) => {
      if ('conditions' in c) c.conditions.forEach((x, i) => walk(x, [...path, 'conditions', i]));
      else if (!known.has(c.field)) ctx.addIssue({ code: 'custom', message: `"${c.field}" is not a field of this trigger`, path: [...path, 'field'] });
    };
    walk(w.condition, ['condition']);
  }
  const approvals = w.actions.filter((a) => a.type === 'require_approval').length;
  w.actions.forEach((a, i) => {
    if (a.type === 'require_approval' && !t.blockable) ctx.addIssue({ code: 'custom', message: `${t.label} cannot be held for approval; use a notification instead`, path: ['actions', i, 'type'] });
    if (a.type === 'escalate' && !approvals) ctx.addIssue({ code: 'custom', message: 'Escalation needs a "require approval" action in the same workflow', path: ['actions', i, 'type'] });
  });
  if (w.actions.filter((a) => a.type === 'escalate').length > 1) ctx.addIssue({ code: 'custom', message: 'Only one escalation per workflow', path: ['actions'] });
});
export type WorkflowConfig = z.infer<typeof workflowConfigSchema>;

/** Renders `{{field}}` placeholders from the payload. Plain text substitution only. */
export function renderMessage(template: string, payload: Record<string, unknown>, trigger?: TriggerKey): string {
  const fields = trigger ? (TRIGGERS[trigger].fields as readonly TriggerField[]) : [];
  return template.replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_.]{0,59})\s*\}\}/g, (_m, path: string) => {
    const v = readPath(payload, path);
    if (v === undefined || v === null) return '';
    const f = fields.find((x) => x.path === path);
    if (f?.type === 'money' && typeof v === 'number') return `₹${(v / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return String(v).slice(0, 120);
  });
}

// ------------------------------------------------------------------ dashboard

export const WIDGET_CATALOG = {
  business_pulse: { label: 'Business pulse', description: 'Today vs yesterday, 14-day trend, best sellers, low stock and latest bills.', permission: 'pos.sale.view', module: 'pos', filters: ['branch'], size: 'lg' },
  sales_summary: { label: 'Sales summary', description: 'Sales, bills and average bill value for the period.', permission: 'pos.sale.view', module: 'pos', filters: ['branch', 'period'], size: 'sm' },
  sales_trend: { label: 'Sales trend', description: 'Daily sales for the period.', permission: 'pos.sale.view', module: 'pos', filters: ['branch', 'period'], size: 'md' },
  top_products: { label: 'Top products', description: 'Best sellers by value for the period.', permission: 'pos.sale.view', module: 'pos', filters: ['branch', 'period'], size: 'sm' },
  payment_mix: { label: 'Payment mix', description: 'How customers paid in the period.', permission: 'pos.sale.view', module: 'pos', filters: ['branch', 'period'], size: 'sm' },
  low_stock: { label: 'Low stock', description: 'Items at or below their reorder level.', permission: 'inventory.stock.view', module: 'inventory', filters: [], size: 'sm' },
  receivables: { label: 'Receivables', description: 'Customers who owe you, largest first.', permission: 'crm.customer.view', module: 'crm', filters: [], size: 'sm' },
  payables: { label: 'Payables', description: 'Supplier bills to pay, with overdue amount.', permission: 'purchasing.receipt.view', module: 'purchasing', filters: ['branch'], size: 'sm' },
  pending_approvals: { label: 'Pending approvals', description: 'Approvals waiting for you.', permission: 'core.approval.view', module: 'core', filters: [], size: 'sm' },
  expenses: { label: 'Expenses', description: 'Expenses by head for the period.', permission: 'accounting.expense.view', module: 'accounting', filters: ['branch', 'period'], size: 'sm' },
  recent_activity: { label: 'Recent activity', description: 'Latest entries from the audit log.', permission: 'core.audit.view', module: 'core', filters: [], size: 'sm' },
} as const;
export type WidgetType = keyof typeof WIDGET_CATALOG;
export const WIDGET_TYPES = Object.keys(WIDGET_CATALOG) as WidgetType[];
export const PERIODS = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', mtd: 'This month' } as const;
export type Period = keyof typeof PERIODS;

export const widgetSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  type: z.enum(WIDGET_TYPES as [WidgetType, ...WidgetType[]]),
  title: z.string().trim().max(60).optional(),
  size: z.enum(['sm', 'md', 'lg']).optional(),
  filters: z.object({
    branch: z.union([z.literal('current'), z.literal('all'), z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)]).default('current'),
    period: z.enum(Object.keys(PERIODS) as [Period, ...Period[]]).default('today'),
  }).default({ branch: 'current', period: 'today' }),
});
export type Widget = z.infer<typeof widgetSchema>;

export const dashboardConfigSchema = z.object({ widgets: z.array(widgetSchema).max(16, 'At most 16 widgets') }).superRefine((c, ctx) => {
  const seen = new Set<string>();
  c.widgets.forEach((w, i) => {
    if (seen.has(w.id)) ctx.addIssue({ code: 'custom', message: 'Duplicate widget id', path: ['widgets', i, 'id'] });
    seen.add(w.id);
  });
});
export type DashboardConfig = z.infer<typeof dashboardConfigSchema>;

/** The built-in home layout (the existing Business pulse) used until a user or role default is saved. */
export const DEFAULT_DASHBOARD: DashboardConfig = { widgets: [{ id: 'pulse', type: 'business_pulse', filters: { branch: 'current', period: 'today' } }] };

// ------------------------------------------------------------------ navigation

export const navigationConfigSchema = z.object({
  hidden: z.array(z.string().regex(/^\/app\/[a-z0-9\-/]{1,60}$/)).max(100).default([]),
  order: z.array(z.string().regex(/^\/app\/[a-z0-9\-/]{1,60}$/)).max(100).default([]),
});
export type NavigationConfig = z.infer<typeof navigationConfigSchema>;

/** Paths that can never be hidden, so an admin cannot lock themselves out of the customiser. */
export const UNHIDEABLE_PATHS = ['/app/customization', '/app/modules', '/app/roles'];

/**
 * Applies org navigation customisation to the items a user may already see.
 * Only hides and reorders: the output is always a subset of `items`, so it can never grant access.
 */
export function applyNavigation<T extends { path: string }>(items: readonly T[], config: NavigationConfig | null | undefined): T[] {
  if (!config) return [...items];
  const hidden = new Set(config.hidden.filter((p) => !UNHIDEABLE_PATHS.includes(p)));
  const rank = new Map(config.order.map((p, i) => [p, i]));
  return items
    .map((item, i) => ({ item, i }))
    .filter(({ item }) => !hidden.has(item.path))
    .sort((a, b) => (rank.get(a.item.path) ?? 1000 + a.i) - (rank.get(b.item.path) ?? 1000 + b.i))
    .map(({ item }) => item);
}

// ------------------------------------------------------------------ notifications

export const SYSTEM_EVENTS = {
  'approval.requested': 'Approval requested',
  'approval.decided': 'Approval decided',
  'approval.escalated': 'Approval escalated',
  'task.assigned': 'Task assigned',
  'form.submitted': 'Form submitted',
  'stock.expiring': 'Stock expires',
} as const;
export type NotificationEvent = TriggerKey | keyof typeof SYSTEM_EVENTS;
export const NOTIFICATION_EVENTS = [...TRIGGER_KEYS, ...(Object.keys(SYSTEM_EVENTS) as (keyof typeof SYSTEM_EVENTS)[])] as NotificationEvent[];
export const eventLabel = (e: string) => (e in TRIGGERS ? TRIGGERS[e as TriggerKey].label : (SYSTEM_EVENTS as Record<string, string>)[e] ?? e);

/**
 * Delivery channels. Email (SMTP) and WhatsApp (Meta Cloud API template messages) are sent by the
 * server when their provider is configured; otherwise each delivery is logged as skipped.
 */
export const CHANNELS = { in_app: { label: 'In-app', available: true }, email: { label: 'Email', available: true }, whatsapp: { label: 'WhatsApp', available: true } } as const;
export type Channel = keyof typeof CHANNELS;

export const notificationRuleSchema = z.object({
  event: z.enum(NOTIFICATION_EVENTS as [NotificationEvent, ...NotificationEvent[]]),
  enabled: z.boolean().default(true),
  channels: z.array(z.enum(['in_app', 'email', 'whatsapp'])).min(1, 'Choose a channel').max(3),
  recipients: z.array(recipientSchema).min(1, 'Choose who is told').max(20),
});
export const notificationsConfigSchema = z.object({ rules: z.array(notificationRuleSchema).max(60) });
export type NotificationsConfig = z.infer<typeof notificationsConfigSchema>;

// ------------------------------------------------------------------ registry

export const CONFIG_SCHEMAS = {
  fields: fieldsConfigSchema,
  forms: formConfigSchema,
  workflows: workflowConfigSchema,
  dashboard: dashboardConfigSchema,
  navigation: navigationConfigSchema,
  notifications: notificationsConfigSchema,
} as const;

/** Allowed config keys per kind (forms and workflows use their own slug). */
export function configKeyProblem(kind: ConfigKind, key: string): string | null {
  if (kind === 'fields') return (CUSTOM_ENTITY_KEYS as string[]).includes(key) ? null : 'Unknown record type';
  if (kind === 'navigation' || kind === 'notifications') return key === 'default' ? null : 'Use the default key';
  if (kind === 'dashboard') return /^role-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key) || key === 'default' ? null : 'Dashboard defaults are per role';
  return /^[a-z][a-z0-9-]{1,39}$/.test(key) ? null : 'Use 2–40 lowercase letters, digits or - and start with a letter';
}
