import type { LocalFile } from '../data';
import { getImageManipulator, getImagePicker } from '../native-modules';

const SIZE = 640;
const unavailable = () => Object.assign(new Error('Photos are not available'), { code: 'photo.unavailable' });

/** Lets people choose or take a square picture, small enough to load at once. Null when they change their mind. */
export async function pickPhoto(from: 'library' | 'camera'): Promise<LocalFile | null> {
  const Picker = getImagePicker();
  if (!Picker) throw unavailable();
  if (from === 'camera' && !(await Picker.requestCameraPermissionsAsync()).granted) {
    throw Object.assign(new Error('No permission'), { code: 'photo.no_camera' });
  }
  const options = { mediaTypes: ['images' as const], allowsEditing: true, aspect: [1, 1] as [number, number], quality: 1 };
  const picked = from === 'camera' ? await Picker.launchCameraAsync(options) : await Picker.launchImageLibraryAsync(options);
  const asset = picked.canceled ? null : picked.assets[0];
  if (!asset) return null;
  const Manipulator = getImageManipulator();
  if (!Manipulator) return { uri: asset.uri, mime: asset.mimeType ?? 'image/jpeg', name: 'avatar.jpg' };
  // Made smaller while decoding (a big photo at full size can use up a phone's memory), then the middle square is
  // taken, because browsers do not crop.
  const reduced = Manipulator.ImageManipulator.manipulate(asset.uri, { maxWidth: SIZE * 3, maxHeight: SIZE * 3 });
  const photo = await reduced.renderAsync();
  const context = Manipulator.ImageManipulator.manipulate(photo);
  const side = Math.min(photo.width, photo.height);
  context.crop({ originX: Math.floor((photo.width - side) / 2), originY: Math.floor((photo.height - side) / 2), width: side, height: side });
  if (side > SIZE) context.resize({ width: SIZE, height: SIZE });
  const image = await context.renderAsync();
  try {
    const saved = await image.saveAsync({ format: Manipulator.SaveFormat.JPEG, compress: 0.85 });
    return { uri: saved.uri, mime: 'image/jpeg', name: 'avatar.jpg', width: saved.width, height: saved.height };
  } finally {
    for (const used of [image, context, photo, reduced]) used.release();
  }
}
