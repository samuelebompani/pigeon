// Picks files and gets them ready to send: photos made smaller, previews made on the device.
// The modules are optional, so each step falls back to something that still works.
import { Platform } from 'react-native';
import { FILE_MAX_BYTES, IMAGE_MAX_BYTES, VIDEO_MAX_BYTES, type MediaKind } from '@pigeon/shared';
import { ApiRequestError, type LocalFile } from '../data';
import { getDocumentPicker, getImageManipulator, getImagePicker, getVideo } from '../native-modules';

export type Picked = LocalFile & { kind: MediaKind };

const web = Platform.OS === 'web';
const PHOTO_SIDE = 2048;
const THUMB_SIDE = 640;
const VIDEO_WAIT_MS = 8000;

const LIMITS: Record<MediaKind, number> = { image: IMAGE_MAX_BYTES, video: VIDEO_MAX_BYTES, file: FILE_MAX_BYTES };
const fail = (code: string) => new ApiRequestError(code, code, 0);

function checkSize(file: Picked): Picked {
  if ((file.sizeBytes ?? 0) > LIMITS[file.kind]) throw fail('media.too_large');
  return file;
}

type ImageSource = Parameters<NonNullable<ReturnType<typeof getImageManipulator>>['ImageManipulator']['manipulate']>[0];

/** A JPEG no larger than `side` on its longest edge. */
async function scaled(source: ImageSource, width: number, height: number, side: number, compress: number) {
  const Manipulator = getImageManipulator();
  if (!Manipulator) return null;
  // A file is made smaller while it is decoded: a 50-megapixel photo at full size would take 200 MB of memory.
  const file = typeof source === 'string';
  const context = Manipulator.ImageManipulator.manipulate(source, file ? { maxWidth: side, maxHeight: side } : undefined);
  if (!file && Math.max(width, height) > side) context.resize(width >= height ? { width: side } : { height: side });
  const image = await context.renderAsync();
  try {
    return await image.saveAsync({ compress, format: Manipulator.SaveFormat.JPEG });
  } finally {
    image.release();
    context.release();
  }
}

function measure(uri: string): Promise<{ width: number; height: number }> {
  if (!web) return Promise.resolve({ width: 0, height: 0 });
  return new Promise((resolve) => {
    const image = new window.Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve({ width: 0, height: 0 });
    image.src = uri;
  });
}

async function preparePhoto(file: Picked): Promise<Picked> {
  let { width = 0, height = 0 } = file;
  if (!width || !height) ({ width, height } = await measure(file.uri));
  const gif = file.mime === 'image/gif' || /\.gif$/i.test(file.name);
  const known = { ...file, width: width || undefined, height: height || undefined };
  try {
    // A moving picture would become a still one: it goes as it is.
    const main = gif ? null : await scaled(file.uri, width, height, PHOTO_SIDE, 0.82);
    const thumb = await scaled(main?.uri ?? file.uri, main?.width ?? width, main?.height ?? height, THUMB_SIDE, 0.7);
    if (!main) return checkSize({ ...known, thumbUri: thumb?.uri });
    return {
      ...known, uri: main.uri, width: main.width, height: main.height, mime: 'image/jpeg', thumbUri: thumb?.uri,
      name: file.name.replace(/\.[^.]*$/, '') + '.jpg', sizeBytes: undefined,
    };
  } catch {
    return checkSize(known); // the original is fine too, if the server takes it
  }
}

/** First moment of a video as a picture, with its real size and length. */
async function prepareVideo(file: Picked): Promise<Picked> {
  checkSize(file);
  try {
    return web ? await webStill(file) : await nativeStill(file);
  } catch {
    return file; // no preview, but the video still goes
  }
}

function withTimeout<T>(work: Promise<T>): Promise<T> {
  return Promise.race([work, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), VIDEO_WAIT_MS))]);
}

async function webStill(file: Picked): Promise<Picked> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  await withTimeout(new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error('video'));
    video.src = file.uri;
  }));
  const at = Math.min(0.5, (video.duration || 0) / 3);
  if (at > 0 && Number.isFinite(at)) {
    await withTimeout(new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
      video.currentTime = at;
    }));
  }
  const { videoWidth: width, videoHeight: height } = video;
  const scale = Math.min(1, THUMB_SIDE / Math.max(width, height, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.7));
  const durationMs = Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : file.durationMs;
  video.removeAttribute('src');
  video.load();
  return { ...file, width, height, durationMs, thumbUri: blob ? URL.createObjectURL(blob) : undefined };
}

async function nativeStill(file: Picked): Promise<Picked> {
  const Video = getVideo();
  if (!Video) return file;
  const player = Video.createVideoPlayer({ uri: file.uri });
  try {
    const [still] = await withTimeout(player.generateThumbnailsAsync(0.3, { maxWidth: THUMB_SIDE, maxHeight: THUMB_SIDE }));
    const saved = still ? await scaled(still, still.width, still.height, THUMB_SIDE, 0.7) : null;
    return { ...file, width: file.width || still?.width, height: file.height || still?.height, thumbUri: saved?.uri };
  } finally {
    player.release();
  }
}

/** Runs just before sending. Throws ApiRequestError when the file is too big. */
export function prepare(file: Picked): Promise<Picked> {
  return file.kind === 'image' ? preparePhoto(file) : file.kind === 'video' ? prepareVideo(file) : Promise.resolve(checkSize(file));
}

// --- Pickers ------------------------------------------------------------------------------------

type Asset = import('expo-image-picker').ImagePickerAsset;

function fromAsset(asset: Asset): Picked {
  const kind = asset.type === 'video' || asset.mimeType?.startsWith('video/') ? 'video' : 'image';
  return {
    kind, uri: asset.uri, mime: asset.mimeType ?? (kind === 'video' ? 'video/mp4' : 'image/jpeg'),
    name: asset.fileName ?? (kind === 'video' ? 'video.mp4' : 'foto.jpg'), sizeBytes: asset.fileSize ?? undefined,
    width: asset.width || undefined, height: asset.height || undefined, durationMs: asset.duration ? Math.round(asset.duration) : undefined,
  };
}

export async function pickPhotos(limit: number): Promise<Picked[]> {
  const Picker = getImagePicker();
  if (!Picker) throw fail('chat.picker_unavailable');
  const result = await Picker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: limit, orderedSelection: true, quality: 1,
  });
  return result.canceled ? [] : result.assets.slice(0, limit).map(fromAsset);
}

export async function takePhoto(): Promise<Picked[]> {
  const Picker = getImagePicker();
  if (!Picker) throw fail('chat.picker_unavailable');
  if (!(await Picker.requestCameraPermissionsAsync()).granted) throw fail('chat.camera_permission');
  const result = await Picker.launchCameraAsync({ mediaTypes: ['images', 'videos'], quality: 1, videoMaxDuration: 120 });
  return result.canceled ? [] : result.assets.map(fromAsset);
}

export async function pickFiles(): Promise<Picked[]> {
  const Picker = getDocumentPicker();
  if (!Picker) throw fail('chat.picker_unavailable');
  const result = await Picker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
  return result.canceled ? [] : result.assets.map((a) => ({
    kind: 'file' as const, uri: a.uri, mime: a.mimeType ?? 'application/octet-stream', name: a.name, sizeBytes: a.size,
  }));
}

/** Files pasted or dropped on the page. Pictures and videos the app can show become previews, the rest are documents. */
export function fromWebFiles(files: Iterable<File>): Picked[] {
  return [...files].map((file) => ({
    kind: /^image\/(jpeg|png|gif|webp)$/.test(file.type) ? 'image' as const : /^video\/(mp4|quicktime|webm)$/.test(file.type) ? 'video' as const : 'file' as const,
    uri: URL.createObjectURL(file), mime: file.type || 'application/octet-stream', name: file.name || 'file', sizeBytes: file.size,
  }));
}
