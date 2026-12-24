// The one instance of everything, wired to the platform. Screens use hooks.ts and actions.ts instead.
import { Platform } from 'react-native';
import { API_URL, WS_URL } from '../config';
import { storage } from '../storage';
import { attachmentFiles } from './attachments';
import { createApi, type Session, type SessionChange } from './http';
import type { OutboxAttachment } from './model';
import { localDb } from './open-db';
import { createRealtime, type RealtimeEvent } from './realtime-client';
import { destroySecretChats } from './secret-host';
import { Store } from './store';
import { Sync } from './sync';
import { vault } from './vault';

export const SESSION_KEY = 'pigeon.session';

export async function readStoredSession(): Promise<Session | null> {
  try {
    const raw = await storage.get(SESSION_KEY);
    const stored = raw ? (JSON.parse(raw) as Session) : null;
    return stored?.accessToken && stored.refreshToken && stored.user ? stored : null;
  } catch {
    return null;
  }
}

let sessionHandler: (next: Session | null, change: SessionChange) => void = () => undefined;
export function onSessionChange(handler: typeof sessionHandler): void {
  sessionHandler = handler;
}

const webLocks = Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator.locks : undefined;

export const http = createApi({
  baseUrl: API_URL,
  onSession: (next, change) => sessionHandler(next, change),
  // Browser tabs share one rotating refresh token, so only one of them may spend it.
  ...(Platform.OS === 'web' ? { readStored: readStoredSession } : {}),
  ...(webLocks ? { exclusive: <T,>(task: () => Promise<T>) => webLocks.request('pigeon-refresh', task) as Promise<T> } : {}),
});

type Listener = (event: RealtimeEvent) => void;
const listeners = new Set<Listener>();

export function subscribeEvents(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function dispatchEvent(event: RealtimeEvent): void {
  for (const run of [(e: RealtimeEvent) => sync.handle(e), ...listeners]) {
    try {
      run(event);
    } catch (err) {
      // One broken listener must not take the others, or the app, down.
      console.warn('[realtime] listener failed', err);
    }
  }
}

export const realtime = createRealtime({
  url: WS_URL,
  getToken: () => http.getSession()?.accessToken ?? null,
  refresh: () => http.refresh(),
  onEvent: dispatchEvent,
});

async function filePart(uri: string, name: string, mime: string): Promise<Blob> {
  if (Platform.OS === 'web') return (await fetch(uri)).blob();
  // React Native streams the file from disk when given this descriptor.
  return { uri, name, type: mime } as unknown as Blob;
}

async function buildForm(file: OutboxAttachment): Promise<FormData> {
  const form = new FormData();
  const add = async (field: string, uri: string, name: string, mime: string) => {
    const part = await filePart(uri, name, mime);
    if (Platform.OS === 'web') form.append(field, part, name);
    else form.append(field, part);
  };
  // Small fields first: the server reads the form as a stream.
  if (file.durationMs) form.append('durationMs', String(Math.max(file.kind === 'voice' ? 300 : 0, Math.round(file.durationMs))));
  if (file.width) form.append('width', String(Math.round(file.width)));
  if (file.height) form.append('height', String(Math.round(file.height)));
  await add('file', file.uri ?? file.ref, file.name, file.mime);
  if (file.thumbUri) await add('thumb', file.thumbUri, 'thumb.jpg', 'image/jpeg');
  return form;
}

export const store = new Store();
export const sync: Sync = new Sync({
  api: http, db: localDb, files: attachmentFiles, store, realtime, buildForm, vault,
  beforeWipe: destroySecretChats, onUnsaved: () => dispatchEvent({ type: 'outbox:unsaved' }),
});
