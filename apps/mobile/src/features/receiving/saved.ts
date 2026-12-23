import { router } from 'expo-router';
import { toast } from '@/ui/sheet';
import type { SavedReceipt } from './submit';

export function showReceipt(r: SavedReceipt) {
  toast(`${r.number} saved${r.fromDrawer ? '. The cash left your drawer.' : ''}`);
  router.dismissTo('/');
  router.push({ pathname: '/purchases/[id]', params: { id: r.id } });
}
