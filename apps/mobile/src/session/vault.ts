import * as SecureStore from 'expo-secure-store';
import { File, Paths } from 'expo-file-system';
import type { Vault } from '@/api/client';

const KEY = 'gdf.refresh';
/** Readable only while the phone is unlocked, and never copied to another device or a backup. */
const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const vault: Vault = {
  read: () => SecureStore.getItemAsync(KEY, OPTS),
  write: (t) => SecureStore.setItemAsync(KEY, t, OPTS),
  clear: () => SecureStore.deleteItemAsync(KEY, OPTS),
};

/**
 * The iOS keychain outlives the app. Without this, installing again (perhaps by the phone's next owner)
 * would open the previous person's session.
 */
export async function clearAfterReinstall() {
  const marker = new File(Paths.document, 'installed');
  if (marker.exists) return;
  await vault.clear();
  await prefs.clear();
  marker.create();
}

/** Small non-secret settings. Kept in the same store to avoid a second storage dependency. */
const PREFS = 'gdf.prefs';
export interface Prefs { biometric?: boolean; branch?: Record<string, string>; email?: string }
let writing: Promise<unknown> = Promise.resolve();
export const prefs = {
  async read(): Promise<Prefs> {
    try {
      return JSON.parse((await SecureStore.getItemAsync(PREFS, OPTS)) ?? '{}') as Prefs;
    } catch {
      return {};
    }
  },
  /** Writes queue up, so two quick changes cannot overwrite each other. */
  patch(p: Partial<Prefs>) {
    const next = writing.then(async () => SecureStore.setItemAsync(PREFS, JSON.stringify({ ...(await prefs.read()), ...p }), OPTS));
    writing = next.catch(() => undefined);
    return next;
  },
  clear: () => SecureStore.deleteItemAsync(PREFS, OPTS),
};
