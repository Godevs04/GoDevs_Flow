import { describe, expect, it } from 'vitest';
import {
  applyNavigation, evaluateCondition, fieldsConfigSchema, formConfigSchema, regexProblem, renderMessage, validateCustomValues, validateFormSubmission, visibleFormFields,
  workflowConfigSchema, type Condition, type CustomFieldDef,
} from '../src/customization';

describe('condition evaluation', () => {
  const po = { totalMinor: 6_200_000, supplierName: 'Thanjavur Rice Mills', lineCount: 3, branchCode: 'GDN', nested: { a: 1 } };
  it('compares numbers, strings and lists', () => {
    expect(evaluateCondition({ op: 'gt', field: 'totalMinor', value: 5_000_000 }, po)).toBe(true);
    expect(evaluateCondition({ op: 'lt', field: 'totalMinor', value: 5_000_000 }, po)).toBe(false);
    expect(evaluateCondition({ op: 'gte', field: 'lineCount', value: 3 }, po)).toBe(true);
    expect(evaluateCondition({ op: 'eq', field: 'branchCode', value: 'gdn' }, po)).toBe(true); // case-insensitive text
    expect(evaluateCondition({ op: 'neq', field: 'branchCode', value: 'MAIN' }, po)).toBe(true);
    expect(evaluateCondition({ op: 'in', field: 'branchCode', value: ['MAIN', 'GDN'] }, po)).toBe(true);
    expect(evaluateCondition({ op: 'in', field: 'branchCode', value: ['MAIN'] }, po)).toBe(false);
    expect(evaluateCondition({ op: 'eq', field: 'nested.a', value: 1 }, po)).toBe(true);
  });
  it('combines with and/or and treats missing or mistyped fields as false', () => {
    const c: Condition = { op: 'and', conditions: [{ op: 'gt', field: 'totalMinor', value: 1 }, { op: 'or', conditions: [{ op: 'eq', field: 'supplierName', value: 'Nobody' }, { op: 'lt', field: 'lineCount', value: 5 }] }] };
    expect(evaluateCondition(c, po)).toBe(true);
    expect(evaluateCondition({ op: 'gt', field: 'missing', value: 1 }, po)).toBe(false);
    expect(evaluateCondition({ op: 'gt', field: 'supplierName', value: 1 }, po)).toBe(false);
    expect(evaluateCondition(null, po)).toBe(true);
  });
  it('never walks prototype properties', () => {
    expect(evaluateCondition({ op: 'eq', field: 'constructor.name', value: 'Object' }, po)).toBe(false);
    expect(evaluateCondition({ op: 'eq', field: '__proto__', value: 'x' } as Condition, po)).toBe(false);
  });
  it('validates workflow conditions against the trigger fields and depth limits', () => {
    const base = { name: 'x', trigger: 'purchase_order.submitted', actions: [{ type: 'notify', to: [{ kind: 'user', id: '0190f3a2-7c4e-7a10-8b2c-3d4e5f607182' }], message: 'hi' }] };
    expect(workflowConfigSchema.safeParse({ ...base, condition: { op: 'gt', field: 'totalMinor', value: 1 } }).success).toBe(true);
    expect(workflowConfigSchema.safeParse({ ...base, condition: { op: 'gt', field: 'salary', value: 1 } }).success).toBe(false);
    let deep: Condition = { op: 'gt', field: 'totalMinor', value: 1 };
    for (let i = 0; i < 5; i++) deep = { op: 'and', conditions: [deep] };
    expect(workflowConfigSchema.safeParse({ ...base, condition: deep }).success).toBe(false);
    expect(workflowConfigSchema.safeParse({ ...base, actions: [{ type: 'escalate', afterHours: 2, to: { kind: 'user', id: '0190f3a2-7c4e-7a10-8b2c-3d4e5f607182' } }] }).success).toBe(false);
  });
  it('renders message placeholders as plain text', () => {
    expect(renderMessage('PO {{ totalMinor }} from {{supplierName}}{{nope}}', po, 'purchase_order.submitted')).toBe('PO ₹62,000.00 from Thanjavur Rice Mills');
  });
});

describe('custom field rules', () => {
  it('screens regexes for catastrophic backtracking', () => {
    for (const bad of ['(a+)+$', '(a|aa)*', '(\\d+)*x', '(?=a)', '(a)\\1', '((a))', 'a'.repeat(101), '[']) expect(regexProblem(bad), bad).not.toBeNull();
    for (const ok of ['^[A-Z]{2}\\d{4}$', '^(INV|PO)-\\d+$', '^\\w+@\\w+\\.com$']) expect(regexProblem(ok), ok).toBeNull();
    expect(fieldsConfigSchema.safeParse({ fields: [{ key: 'x1', label: 'X', type: 'text', validation: { pattern: { kind: 'custom', regex: '(a+)+' } } }] }).success).toBe(false);
  });
  it('validates values, required flags and partial updates', () => {
    const defs = fieldsConfigSchema.parse({ fields: [
      { key: 'fabric', label: 'Fabric', type: 'dropdown', required: true, options: ['Silk', 'Cotton'] },
      { key: 'size', label: 'Size', type: 'number', validation: { min: 1, max: 10 } },
      { key: 'since', label: 'Since', type: 'date' },
    ] }).fields as CustomFieldDef[];
    expect(validateCustomValues(defs, {}).errors).toEqual({ fabric: 'Fabric is required' });
    expect(validateCustomValues(defs, { fabric: 'Silk', size: '4', since: '2026-02-30x' }).errors).toEqual({ since: 'Use a date (YYYY-MM-DD)' });
    expect(validateCustomValues(defs, { fabric: 'Silk', size: '4' }).values).toEqual({ fabric: 'Silk', size: 4 });
    expect(validateCustomValues(defs, { size: 3 }, { partial: true, existing: { fabric: 'Cotton' } }).values).toEqual({ fabric: 'Cotton', size: 3 });
    expect(validateCustomValues(defs, { size: 3 }, { partial: true, existing: {} }).errors).toEqual({ fabric: 'Fabric is required' });
    expect(validateCustomValues(defs, ['x']).errors.custom).toBeDefined();
  });
});

describe('forms', () => {
  const form = formConfigSchema.parse({ name: 'Feedback', fields: [
    { key: 'visit', label: 'Visit type', type: 'dropdown', options: ['Store', 'Online'], required: true },
    { key: 'store', label: 'Which store', type: 'text', required: true, showIf: { field: 'visit', equals: 'Store' } },
    { key: 'aisle', label: 'Aisle', type: 'text', showIf: { field: 'store', equals: 'Main' } },
  ] });
  it('shows a field only when its condition holds, transitively', () => {
    expect(visibleFormFields(form.fields, { visit: 'Online', store: 'Main' }).map((f) => f.key)).toEqual(['visit']);
    expect(visibleFormFields(form.fields, { visit: 'Store', store: 'Main' }).map((f) => f.key)).toEqual(['visit', 'store', 'aisle']);
  });
  it('requires visible required fields only', () => {
    expect(validateFormSubmission(form, { visit: 'Online' }).errors).toEqual({});
    expect(validateFormSubmission(form, { visit: 'Store' }).errors).toEqual({ store: 'Which store is required' });
  });
});

describe('navigation customisation', () => {
  const items = [{ path: '/app/pos' }, { path: '/app/sales' }, { path: '/app/customers' }];
  it('only hides and reorders: never adds items', () => {
    const out = applyNavigation(items, { hidden: ['/app/sales'], order: ['/app/users', '/app/customers'] });
    expect(out.map((i) => i.path)).toEqual(['/app/customers', '/app/pos']);
    expect(out.every((i) => items.includes(i))).toBe(true);
  });
  it('cannot hide the customiser itself', () => {
    expect(applyNavigation([{ path: '/app/customization' }], { hidden: ['/app/customization'], order: [] })).toHaveLength(1);
  });
});
