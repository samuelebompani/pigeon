// Messages waiting to be sent. Each one is written to disk before the first attempt and removed only after
// the server has it, so nothing is lost by a crash. One lane per chat keeps the order; the clientId makes
// repeats harmless.
import type { MessageV2 } from '@pigeon/shared';
import { ApiRequestError } from './http';
import type { LocalDb } from './local-db';
import {
  newClientId, replyPreview, type OutboxAttachment, type OutboxEntry, type OutgoingMessage,
} from './model';

export interface AttachmentFiles {
  /** Makes a copy that survives a restart and returns a reference to it. */
  keep(id: string, uri: string, name: string): Promise<string>;
  /** Address usable now, or null when the file is gone. */
  resolve(ref: string): Promise<string | null>;
  drop(ref: string): Promise<void>;
  clear(): Promise<void>;
}

export type OutboxDeps = {
  db: LocalDb;
  files: AttachmentFiles;
  /** Uploads the file and returns its media id. */
  upload(entry: OutboxEntry, file: OutboxAttachment, signal: AbortSignal): Promise<number>;
  post(entry: OutboxEntry): Promise<MessageV2>;
  onChange(chatId: number, entries: OutboxEntry[]): void;
  onSent(entry: OutboxEntry, message: MessageV2, remaining: OutboxEntry[]): void;
  /** Told once per session when a message has to wait and is not on disk. */
  onUnsaved?(): void;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: never) => void;
  random?: () => number;
};

const PREFIX = 'outbox:';
const MAX_BUSY_ATTEMPTS = 8;
/** Every new message and every reconnect tries again at once, so attempts alone say nothing about time. */
const MIN_BUSY_MS = 5 * 60_000;

export class Outbox {
  private entries: OutboxEntry[] = [];
  private lanes = new Set<number>();
  private aborts = new Map<string, AbortController>();
  private timer: unknown = null;
  private failures = 0;
  private lastSeq = 0;
  private stopped = false;
  private warned = false;
  /** Messages whose file could not be copied: after a restart only the text would be left. */
  private fileUnsaved = new Set<string>();
  /** Messages that were on the disk for certain. Gone from there means sent or cancelled in another tab. */
  private stored = new Set<string>();
  private ready: Promise<void>;

  /** Where a message found at the start was saved: older versions used shorter keys. */
  private keys = new Map<string, string>();

  /** Two tabs may write in the same millisecond, so the time alone is not enough. */
  private keyOf(entry: OutboxEntry): string {
    return this.keys.get(entry.clientId) ?? `${PREFIX}${String(entry.seq).padStart(16, '0')}:${entry.clientId}`;
  }

  constructor(private deps: OutboxDeps) {
    this.ready = this.restore();
  }

  private async restore(): Promise<void> {
    const rows = await this.deps.db.entries<OutboxEntry>(PREFIX);
    if (this.stopped) return;
    for (const [key, entry] of rows) this.keys.set(entry.clientId, key);
    const restored = await Promise.all(rows.map(async ([, entry]) => {
      const file = entry.attachment;
      if (!file) return entry;
      return {
        ...entry,
        attachment: {
          ...file,
          uri: await this.deps.files.resolve(file.ref).catch(() => null),
          thumbUri: file.thumbRef ? await this.deps.files.resolve(file.thumbRef).catch(() => null) : null,
        },
      };
    }));
    for (const entry of restored) this.stored.add(entry.clientId);
    // Anything typed while the disk was being read comes after what was already waiting.
    this.entries = [...restored, ...this.entries].sort((a, b) => a.seq - b.seq);
    this.lastSeq = Math.max(this.lastSeq, ...this.entries.map((e) => e.seq), 0);
    for (const chatId of new Set(restored.map((e) => e.chatId))) this.changed(chatId);
  }

  list(chatId: number): OutboxEntry[] {
    return this.entries.filter((e) => e.chatId === chatId);
  }

  get size(): number {
    return this.entries.length;
  }

  /** Shows the message at once and returns its clientId. Sending happens in the background. */
  enqueue(chatId: number, message: OutgoingMessage): string {
    const now = Date.now();
    // Based on the clock, so entries sort correctly across restarts too.
    this.lastSeq = Math.max(now, this.lastSeq + 1);
    const file = message.attachment;
    const entry: OutboxEntry = {
      clientId: newClientId(now), seq: this.lastSeq, chatId, createdAt: new Date(now).toISOString(),
      content: message.content?.trim() ?? '', sticker: message.sticker ?? null, mentions: message.mentions ?? [],
      replyTo: message.replyTo ? replyPreview(message.replyTo) : null,
      poll: message.poll ?? null, postcard: message.postcard ?? null,
      attachment: file
        ? {
          kind: file.kind, mime: file.mime, name: file.name, sizeBytes: file.sizeBytes, width: file.width,
          height: file.height, durationMs: file.durationMs, ref: file.uri, thumbRef: file.thumbUri ?? null,
          uri: file.uri, thumbUri: file.thumbUri ?? null, mediaId: null,
        }
        : null,
      state: 'sending', errorCode: null, attempts: 0,
    };
    this.entries.push(entry);
    this.changed(chatId);
    void this.persistNew(entry).then(() => this.kick());
    return entry.clientId;
  }

  private async persistNew(entry: OutboxEntry): Promise<void> {
    // Text is on disk before anything else; the file copy may take longer.
    await this.save(entry);
    const file = entry.attachment;
    if (!file?.uri) return;
    try {
      const ref = await this.deps.files.keep(entry.clientId, file.uri, file.name);
      const thumbRef = file.thumbUri ? await this.deps.files.keep(`${entry.clientId}-t`, file.thumbUri, 'thumb.jpg') : null;
      const current = this.find(entry.clientId);
      if (!current?.attachment) {
        await this.deps.files.drop(ref);
        if (thumbRef) await this.deps.files.drop(thumbRef);
        return;
      }
      await this.patch(current, { attachment: { ...current.attachment, ref, thumbRef } }, false);
    } catch {
      // Keep the original address: good enough while the app stays open.
      this.fileUnsaved.add(entry.clientId);
      const current = this.find(entry.clientId);
      if (current) await this.save(current);
    }
  }

  async retry(clientId: string): Promise<void> {
    const entry = this.find(clientId);
    if (!entry || entry.state !== 'failed') return;
    await this.patch(entry, { state: 'sending', errorCode: null, attempts: 0, busy: 0, busySince: undefined, reuploaded: false });
    this.kick();
  }

  /** Gives up on a message, stopping its upload. */
  async discard(clientId: string): Promise<void> {
    const entry = this.find(clientId);
    if (!entry) return;
    this.aborts.get(clientId)?.abort();
    await this.forget(entry);
    this.changed(entry.chatId);
  }

  /** Starts every idle lane. Call it when the network comes back. */
  kick(): void {
    if (this.stopped) return;
    if (this.timer !== null) {
      (this.deps.clearTimer ?? clearTimeout)(this.timer as never);
      this.timer = null;
    }
    void this.ready.then(() => {
      for (const chatId of new Set(this.entries.map((e) => e.chatId))) void this.runLane(chatId);
    });
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) (this.deps.clearTimer ?? clearTimeout)(this.timer as never);
    for (const abort of this.aborts.values()) abort.abort();
  }

  private async runLane(chatId: number): Promise<void> {
    if (this.lanes.has(chatId) || this.stopped) return;
    this.lanes.add(chatId);
    try {
      for (;;) {
        const entry = this.entries.find((e) => e.chatId === chatId && e.state === 'sending');
        if (!entry || this.stopped || !(await this.attempt(entry.clientId))) break;
      }
    } finally {
      this.lanes.delete(chatId);
    }
  }

  /** Returns false when the lane should wait for a later retry. */
  private async attempt(clientId: string): Promise<boolean> {
    const abort = new AbortController();
    this.aborts.set(clientId, abort);
    try {
      let entry = this.find(clientId);
      if (entry && this.stored.has(clientId)) {
        const row = await this.deps.db.read(this.keyOf(entry));
        if (row.read && row.value === null) {
          await this.discard(clientId);
          return true;
        }
      }
      if (entry?.attachment && entry.attachment.mediaId === null) {
        const file = entry.attachment;
        const uri = (await this.deps.files.resolve(file.ref).catch(() => null)) ?? file.uri;
        if (!uri) throw new ApiRequestError('media.missing', 'File is gone', 400);
        const mediaId = await this.deps.upload(entry, { ...file, uri }, abort.signal);
        entry = this.find(clientId);
        // Remember the upload: a retry must not send the bytes again.
        if (entry?.attachment) entry = await this.patch(entry, { attachment: { ...entry.attachment, mediaId } }, false);
      }
      if (!entry || this.stopped) return !this.stopped;
      const message = await this.deps.post(entry);
      this.failures = 0;
      if (this.stopped) return false;
      const remaining = this.list(entry.chatId).filter((e) => e.clientId !== clientId);
      this.deps.onSent(entry, message, remaining);
      await this.forget(entry);
      return true;
    } catch (err) {
      const entry = this.find(clientId);
      if (!entry || this.stopped) return !this.stopped; // discarded meanwhile
      const error = err instanceof ApiRequestError ? err : new ApiRequestError('common.server', String(err), 0);
      if (error.status === 401) { // the session decides what happens next, unless another tab has already renewed it
        this.scheduleRetry();
        return false;
      }
      const attempts = entry.attempts + 1;
      const offline = error.status === 0;
      const busy = (entry.busy ?? 0) + (offline ? 0 : 1);
      const busySince = offline ? entry.busySince : entry.busySince ?? Date.now();
      if (error.retryable && (offline || busy < MAX_BUSY_ATTEMPTS || Math.abs(Date.now() - (busySince ?? 0)) < MIN_BUSY_MS)) {
        await this.patch(entry, { attempts, busy, busySince }, false);
        // Sent at once, nobody needs to know. Having to wait is when an unsaved message can be lost.
        if (this.find(clientId)?.unsaved && !this.warned) {
          this.warned = true;
          this.deps.onUnsaved?.();
        }
        this.scheduleRetry();
        return false;
      }
      // The upload may have expired on the server: one more try from the file.
      if (entry.attachment?.mediaId && error.status !== 409 && error.status !== 403 && !entry.reuploaded) {
        await this.patch(entry, { attempts, reuploaded: true, attachment: { ...entry.attachment, mediaId: null } }, false);
        return true;
      }
      // Refused for good. Show it as failed and let the next messages go.
      await this.patch(entry, { state: 'failed', errorCode: error.code, attempts });
      return true;
    } finally {
      this.aborts.delete(clientId);
    }
  }

  private scheduleRetry(): void {
    if (this.timer !== null || this.stopped) return;
    this.failures += 1;
    const ceiling = Math.min(60_000, 1500 * 2 ** Math.min(this.failures, 6));
    const delay = ceiling * (0.5 + (this.deps.random ?? Math.random)() / 2);
    this.timer = (this.deps.setTimer ?? setTimeout)(() => {
      this.timer = null;
      this.kick();
    }, delay);
  }

  private find(clientId: string): OutboxEntry | undefined {
    return this.entries.find((e) => e.clientId === clientId);
  }

  private async patch(entry: OutboxEntry, change: Partial<OutboxEntry>, visible = true): Promise<OutboxEntry> {
    // From the newest version: another step may have changed it while this one was waiting.
    const next = { ...(this.find(entry.clientId) ?? entry), ...change };
    this.entries = this.entries.map((e) => (e.clientId === entry.clientId ? next : e));
    if (visible) this.changed(entry.chatId);
    await this.save(next);
    return this.find(entry.clientId) ?? next;
  }

  private async save(entry: OutboxEntry): Promise<void> {
    if (this.stopped) return;
    const { unsaved: _flag, ...row } = entry;
    const written = await this.deps.db.save(this.keyOf(entry), row);
    if (written) this.stored.add(entry.clientId);
    const saved = written && !this.fileUnsaved.has(entry.clientId);
    const current = this.find(entry.clientId);
    if (this.stopped || !current || Boolean(current.unsaved) === !saved) return;
    this.entries = this.entries.map((e) => (e === current ? { ...current, unsaved: !saved } : e));
    this.changed(entry.chatId);
  }

  private async forget(entry: OutboxEntry): Promise<void> {
    const file = this.find(entry.clientId)?.attachment ?? entry.attachment;
    this.entries = this.entries.filter((e) => e.clientId !== entry.clientId);
    this.fileUnsaved.delete(entry.clientId);
    this.stored.delete(entry.clientId);
    await this.deps.db.remove(this.keyOf(entry));
    if (file) {
      await this.deps.files.drop(file.ref).catch(() => undefined);
      if (file.thumbRef) await this.deps.files.drop(file.thumbRef).catch(() => undefined);
    }
  }

  private changed(chatId: number): void {
    if (!this.stopped) this.deps.onChange(chatId, this.list(chatId));
  }
}
