/** Taking or choosing a picture. It is made smaller on the phone, which also leaves out where and when it was taken. */
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import type { Upload } from '@/api/client';

export interface Photo { uri: string; name: string }
export type PhotoResult = Photo | 'cancelled' | 'no-camera';

/** Item photos are looked at small; a bill has to stay readable. */
export const ITEM_PHOTO = 1200;
export const BILL_PHOTO = 2400;

export const getPhoto = async (from: 'camera' | 'library', name: string, max = ITEM_PHOTO): Promise<PhotoResult> => { const r = await getPhotos(from, name, 1, max); return typeof r === 'string' ? r : r[0] ?? 'cancelled'; };

/** Several pictures at once from the library; the camera takes one at a time. */
export async function getPhotos(from: 'camera' | 'library', name: string, most: number, max = ITEM_PHOTO): Promise<Photo[] | 'cancelled' | 'no-camera'> {
  // The photo library picker shows only what the person taps, so it needs no permission.
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return 'no-camera';
  const r = await (from === 'camera' ? ImagePicker.launchCameraAsync({ mediaTypes: ['images'] }) : ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], ...(most > 1 ? { allowsMultipleSelection: true, selectionLimit: most, orderedSelection: true } : {}) }));
  if (r.canceled || !r.assets.length) return 'cancelled';
  const out: Photo[] = [];
  for (const a of r.assets.slice(0, most)) out.push(await smaller(a, name, max));
  return out;
}
async function smaller(a: ImagePicker.ImagePickerAsset, name: string, max: number): Promise<Photo> {
  const work = ImageManipulator.manipulate(a.uri);
  if (Math.max(a.width, a.height) > max) work.resize(a.width >= a.height ? { width: max } : { height: max });
  const { uri } = await (await work.renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
  return { uri, name: `${name}.jpg` };
}

export async function asUpload(p: Photo): Promise<Upload> {
  return { bytes: new Uint8Array(await new File(p.uri).arrayBuffer()), type: 'image/jpeg', name: p.name };
}
