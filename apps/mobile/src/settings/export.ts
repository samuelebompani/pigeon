import { Platform } from 'react-native';
import { getSharing } from '../native-modules';

/** Hands a JSON file to the person: a download in browsers, the share sheet on phones. */
export async function saveJson(name: string, data: unknown): Promise<void> {
  const text = JSON.stringify(data, null, 2);
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  const { File, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(text);
  const Sharing = getSharing();
  if (!Sharing || !(await Sharing.isAvailableAsync())) throw Object.assign(new Error('No share sheet'), { code: 'share.unavailable' });
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
  try {
    file.delete(); // it holds every message: do not leave it lying around
  } catch {
    // the system empties the cache folder by itself
  }
}
