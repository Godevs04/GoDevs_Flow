import { Camera, Images } from 'lucide-react-native';
import { useState } from 'react';
import { Linking } from 'react-native';
import { getPhoto, type Photo } from '@/lib/photo';
import { errorText } from '@/session/store';
import { ListItem, Notice, Panel, TextLink } from './base';
import { BottomSheet } from './sheet';

/** Asks where the picture comes from and hands it over ready to send. */
export function PhotoSheet({ open, title, name, max, onClose, onPhoto }: { open: boolean; title: string; name: string; max?: number; onClose: () => void; onPhoto: (p: Photo) => void }) {
  const [problem, setProblem] = useState<'camera' | string | null>(null);
  const close = () => { setProblem(null); onClose(); };
  const take = async (from: 'camera' | 'library') => {
    try {
      const r = await getPhoto(from, name, max);
      if (r === 'no-camera') return setProblem('camera');
      if (r === 'cancelled') return;
      close();
      onPhoto(r);
    } catch (e) {
      setProblem(errorText(e));
    }
  };
  return (
    <BottomSheet open={open} title={title} onClose={close}>
      {problem === 'camera' ? <Notice tone="warning" action={<TextLink label="Open settings" onPress={() => void Linking.openSettings()} />}>Camera access is off for this app. Turn it on in settings, or choose a picture you already have.</Notice> : problem ? <Notice tone="danger">{problem}</Notice> : null}
      <Panel>
        <ListItem first icon={Camera} title="Take a photo" onPress={() => void take('camera')} />
        <ListItem icon={Images} title="Choose from your photos" onPress={() => void take('library')} />
      </Panel>
    </BottomSheet>
  );
}
