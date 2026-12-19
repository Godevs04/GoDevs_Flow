import type { Request } from 'express';
import { validateCustomValues, type CustomEntity, type CustomFieldDef, type CustomValue, type FieldsConfig } from '@godevsflow/shared/customization';
import { AppError } from '../../lib/errors';
import { getConfig } from './config.service';

export async function customFieldDefs(entity: CustomEntity): Promise<CustomFieldDef[]> {
  const c = await getConfig<FieldsConfig>('fields', entity);
  return c && c.status === 'active' ? c.data.fields : [];
}

/**
 * Server-side validation of the `custom` map on create/update of a record.
 * Returns the value to store, or `undefined` when nothing should change (update without `custom`).
 * Errors are reported as `custom.<key>` field errors so forms can show them inline.
 */
export async function customFromBody(req: Request, entity: CustomEntity, existing?: { custom?: unknown } | null): Promise<Record<string, CustomValue> | undefined> {
  const raw = (req.body as Record<string, unknown> | undefined)?.custom;
  const isUpdate = existing !== undefined;
  if (isUpdate && raw === undefined) return undefined;
  const defs = await customFieldDefs(entity);
  if (!defs.length) {
    if (raw !== undefined && raw !== null && Object.keys(raw as object).length) throw new AppError('VALIDATION_FAILED', 'This record type has no custom fields', { fields: { custom: 'No custom fields are configured' } });
    return isUpdate ? undefined : undefined;
  }
  const { values, errors } = validateCustomValues(defs, raw, { partial: isUpdate, existing: (existing?.custom as Record<string, unknown> | undefined) ?? null });
  if (Object.keys(errors).length) {
    const fields = Object.fromEntries(Object.entries(errors).map(([k, v]) => [k === 'custom' ? 'custom' : `custom.${k}`, v]));
    throw new AppError('VALIDATION_FAILED', 'Some custom fields need attention', { fields });
  }
  return values;
}
