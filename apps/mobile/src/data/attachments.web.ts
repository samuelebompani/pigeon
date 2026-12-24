import { localDb } from './open-db';
import type { AttachmentFiles } from './outbox';

// blob: URLs die with the page, so the bytes themselves go to IndexedDB (wiped with the cache on logout).
const urls = new Map<string, string>();

export const attachmentFiles: AttachmentFiles = {
  async keep(id, uri) {
    const blob = await (await fetch(uri)).blob();
    if (!(await localDb.save(`blob:${id}`, blob))) throw new Error('File was not saved');
    urls.set(id, uri);
    return `idb:${id}`;
  },
  async resolve(ref) {
    if (!ref.startsWith('idb:')) return ref;
    const id = ref.slice(4);
    const known = urls.get(id);
    if (known) return known;
    const blob = await localDb.get<Blob>(`blob:${id}`);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    urls.set(id, url);
    return url;
  },
  async drop(ref) {
    if (!ref.startsWith('idb:')) return;
    const id = ref.slice(4);
    const url = urls.get(id);
    // The bubble may still show the local file for a moment after sending.
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000);
    urls.delete(id);
    await localDb.remove(`blob:${id}`);
  },
  async clear() {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
  },
};
