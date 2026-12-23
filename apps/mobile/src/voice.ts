import { Platform } from 'react-native';
import { API_URL } from './config';
import { ApiRequestError, getApiSession } from './api';

export type UploadedVoice = { id: number; durationMs: number; mime: string };

/**
 * Uploads a recorded voice note. Web records webm blobs, native records m4a
 * files (RN sends them through FormData with a file descriptor).
 */
export async function uploadVoice(uri: string, durationMs: number): Promise<UploadedVoice> {
  const session = getApiSession();
  if (!session?.accessToken) throw new ApiRequestError('auth.required', 'Not logged in', 401);

  const form = new FormData();
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    form.append('file', blob, 'voice.webm');
  } else {
    form.append('file', {
      uri,
      name: 'voice.m4a',
      type: 'audio/m4a',
    } as unknown as Blob);
  }
  form.append('durationMs', String(Math.max(300, Math.round(durationMs))));

  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/media/voice`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.accessToken}` },
      body: form,
    });
  } catch {
    throw new ApiRequestError('common.network', 'Network error', 0);
  }
  const data = (await res.json().catch(() => null)) as
    | { media?: UploadedVoice; error?: { code?: string } }
    | null;
  if (!res.ok || !data?.media) {
    throw new ApiRequestError(data?.error?.code ?? 'common.server', 'Upload failed', res.status);
  }
  return data.media;
}
