import { Platform } from 'react-native';
import type { MediaAttachment } from '@pigeon/shared';
import { ApiRequestError, mediaUrl } from '../data';
import { getSharing } from '../native-modules';

function nameOf(media: MediaAttachment): string {
  const extension = media.mime.split('/')[1]?.replace('jpeg', 'jpg').replace('quicktime', 'mov') ?? 'bin';
  return (media.fileName || `piccione-${media.mediaId}.${extension}`).replace(/[\\/:*?"<>|]/g, '_');
}

/** Browsers download it; phones open the share sheet, where "save" is. */
export async function saveMedia(media: MediaAttachment): Promise<void> {
  const uri = mediaUrl(media.url);
  if (!uri) throw new ApiRequestError('media.missing', 'media.missing', 0);
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    if (!response.ok) throw new ApiRequestError('media.missing', 'media.missing', response.status);
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = nameOf(media);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  const Sharing = getSharing();
  if (!Sharing) throw new ApiRequestError('chat.picker_unavailable', 'chat.picker_unavailable', 0);
  const { Directory, File, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  const folder = new Directory(Paths.cache, 'shared');
  folder.create({ intermediates: true, idempotent: true });
  const target = new File(folder, nameOf(media));
  if (target.exists) target.delete();
  const file = await File.downloadFileAsync(uri, target);
  await Sharing.shareAsync(file.uri, { mimeType: media.mime });
}
