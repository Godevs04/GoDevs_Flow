import { Controller, type Control, type FieldPath, type FieldValues, type UseFormSetError } from 'react-hook-form';
import type { ComponentProps } from 'react';
import { ApiError } from '@/api/client';
import { TextInput } from './inputs';

/** A text input bound to a React Hook Form field. */
export function FormInput<T extends FieldValues>({ control, name, ...p }: { control: Control<T>; name: FieldPath<T> } & Omit<ComponentProps<typeof TextInput>, 'value' | 'onChangeText' | 'error'>) {
  return <Controller control={control} name={name} render={({ field: f, fieldState }) => <TextInput {...p} value={(f.value as string) ?? ''} onChangeText={f.onChange} onBlur={f.onBlur} error={fieldState.error?.message} />} />;
}

/** Puts the server's own field messages next to the matching inputs. */
export function applyFieldErrors<T extends FieldValues>(e: unknown, setError: UseFormSetError<T>, names: readonly FieldPath<T>[]) {
  if (!(e instanceof ApiError)) return;
  for (const [k, message] of Object.entries(e.details?.fields ?? {})) {
    const name = names.find((n) => n === k);
    if (name) setError(name, { message });
  }
}
