import type { AttachmentFiles } from './outbox';

// Picker and recorder files live in a cache the system may empty, so files waiting to be sent are copied.
// Only the file name is stored: the app folder moves between iOS updates.
const DIR = 'outbox';

function fs() {
  return require('expo-file-system') as typeof import('expo-file-system');
}

export const attachmentFiles: AttachmentFiles = {
  async keep(id, uri, name) {
    try {
      const { Directory, File, Paths } = fs();
      const dir = new Directory(Paths.document, DIR);
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const extension = /\.[a-zA-Z0-9]{1,8}$/.exec(name)?.[0] ?? '';
      const target = new File(dir, `${id}${extension}`);
      await new File(uri).copy(target);
      return `file:${target.name}`;
    } catch {
      return uri; // still works as long as the original file is there
    }
  },
  async resolve(ref) {
    if (!ref.startsWith('file:') || ref.startsWith('file://')) return ref;
    const { File, Paths } = fs();
    const file = new File(Paths.document, DIR, ref.slice(5));
    return file.exists ? file.uri : null;
  },
  async drop(ref) {
    if (!ref.startsWith('file:') || ref.startsWith('file://')) return;
    try {
      const { File, Paths } = fs();
      const file = new File(Paths.document, DIR, ref.slice(5));
      if (file.exists) file.delete();
    } catch {
      // cleaned up on logout
    }
  },
  async clear() {
    try {
      const { Directory, Paths } = fs();
      const dir = new Directory(Paths.document, DIR);
      if (dir.exists) dir.delete();
    } catch {
      // nothing to clean
    }
  },
};
