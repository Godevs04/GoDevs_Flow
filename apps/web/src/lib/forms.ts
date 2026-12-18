import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from './api';
import { toast } from '../ui/feedback';

/** Maps server field errors onto the form; anything else becomes a toast. Returns true if handled as fields. */
export function applyServerErrors<T extends FieldValues>(e: unknown, setError: UseFormSetError<T>, map: Record<string, Path<T>> = {}) {
  if (e instanceof ApiError && e.details?.fields) {
    let applied = false;
    for (const [k, msg] of Object.entries(e.details.fields)) {
      const target = (map[k] ?? k) as Path<T>;
      setError(target, { type: 'server', message: msg });
      applied = true;
    }
    if (applied) return true;
  }
  toast.error(e);
  return false;
}
