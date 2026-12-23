/**
 * Work in progress kept on the phone, one file per organisation and person, so closing the app or a crash does not
 * lose it. While nobody is signed in nothing is stored. The file stays for the same person's next sign-in.
 */
import { File, Paths } from 'expo-file-system';
import type { StoreApi, UseBoundStore } from 'zustand';
import { onTenantChange, useSession } from '@/session/store';

export function slot(name: string) {
  const s = useSession.getState().session;
  return s ? new File(Paths.document, `${name}-${s.organization.id}-${s.user.id}.json`) : null;
}

/** Returns the function that loads the signed-in person's copy. */
export function keepOnPhone<T extends { lines: unknown[] }>(name: string, use: UseBoundStore<StoreApi<T>>, empty: T, isBlank: (t: T) => boolean) {
  let owner: File | null = null;
  use.subscribe((t) => {
    if (!owner) return;
    try {
      if (isBlank(t)) {
        if (owner.exists) owner.delete();
        return;
      }
      owner.create({ overwrite: true });
      owner.writeSync(JSON.stringify(t));
    } catch {
      /* no space left: work goes on, only the stored copy is missing */
    }
  });
  onTenantChange(() => {
    owner = null;
    use.setState(empty, true);
  });
  return () => {
    const file = slot(name);
    let saved: T | null = null;
    try {
      if (file?.exists) saved = JSON.parse(file.textSync()) as T;
    } catch {
      /* unreadable file: start empty */
    }
    owner = null;
    use.setState(Array.isArray(saved?.lines) ? { ...empty, ...saved } : empty, true);
    owner = file;
  };
}
