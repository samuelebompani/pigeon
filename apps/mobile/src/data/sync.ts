// Keeps the store, the disk cache and the server in step. The only place that turns events into state.
import type {
  ChatStateV2, HomePayloadV2, MessageV2, NestPayload, PigeonState, UserV2,
} from '@pigeon/shared';
import { ApiRequestError, type Api } from './http';
import { fullChat, fullHome } from './compat';
import { volatileDb, type LocalDb } from './local-db';
import { setServerTime, type Draft, type OutboxAttachment, type OutboxEntry, type OutgoingMessage } from './model';
import { Outbox, type AttachmentFiles } from './outbox';
import type { Realtime, RealtimeEvent } from './realtime-client';
import type { Store } from './store';
import type { Vault } from './vault-types';

const CACHED_MESSAGES = 100;
/** Recent chats refreshed in the background after connecting, so they open offline later. */
const WARM_CHATS = 12;
const KEEP_IN_MEMORY = 15;

export type SyncDeps = {
  api: Api;
  db: LocalDb;
  files: AttachmentFiles;
  store: Store;
  realtime: Pick<Realtime, 'getActiveFocus'>;
  /** Secret chat keys: wiped together with the cache. */
  vault: Pick<Vault, 'clear'>;
  /** Secret chats go first: they stop their own work and destroy their records. */
  beforeWipe?: () => Promise<void>;
  /** A message waits to be sent but could not be written to disk. */
  onUnsaved?: () => void;
  buildForm: (file: OutboxAttachment) => Promise<FormData>;
  /** Mark left while a wipe is under way. It survives a restart, so a wipe cut short is finished later. */
  wipe?: { begin(): Promise<void>; pending(): Promise<boolean>; done(): Promise<void> };
  saveDelayMs?: number;
  /** Pause before asking the disk again whose data it holds. */
  ownerRetryMs?: number;
  /** First pause before asking again for something the network lost. */
  retryMs?: number;
};

type Page = { messages: MessageV2[]; hasMore: boolean };

export function isGone(error: unknown): boolean {
  return error instanceof ApiRequestError && (error.code === 'chat.not_found' || error.code === 'chat.not_member');
}

export class Sync {
  outbox: Outbox | null = null;
  private open = new Map<number, number>();
  private recent: number[] = [];
  private hydrating = new Map<number, Promise<void>>();
  private loads = new Map<number, Promise<void>>();
  /** Chats whose older messages may have been edited or deleted while we were away. */
  private stale = new Set<number>();
  private homeLoad: Promise<void> | null = null;
  private homeAgain = false;
  private saves = new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => Promise<void>; value: () => unknown }>();
  private readSent = new Map<number, number>();
  /** Chats opened while offline that the server still has as marked unread. */
  private unmark = new Set<number>();
  private deliveredSent = new Map<number, number>();
  private deliveredTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private typingSent = new Map<number, { at: number; stop: ReturnType<typeof setTimeout> }>();
  private sweeper: ReturnType<typeof setInterval> | null = null;
  /** Changes on start and stop: answers that belong to a previous session are thrown away. */
  private session = 0;

  /** The last stop(), so a quick logout and login cannot wipe the new session's data. */
  private stopping: Promise<void> = Promise.resolve();

  /** The disk, or only memory when nobody can tell whose data the disk holds. */
  private db: LocalDb = volatileDb();
  /** Until start() knows whose data the disk holds, nobody reads it and nobody writes. */
  private opening: Promise<void> = Promise.resolve();
  /** Sent before the outbox was ready. */
  private early: Array<[chatId: number, message: OutgoingMessage]> = [];

  constructor(private deps: SyncDeps) {}

  private get store() {
    return this.deps.store;
  }

  // --- Session -------------------------------------------------------------------
  /** Name or picture changed: bubbles still waiting show the new one. */
  setMe(user: UserV2): void {
    if (this.store.me?.id === user.id) this.store.me = user;
  }

  /**
   * Shows the cached data of this user, then refreshes it. False when the disk could not say whose data it holds:
   * the session then lives in memory, shows nothing from the disk and leaves it as it is.
   */
  async start(user: UserV2): Promise<boolean> {
    const mine = ++this.session;
    const { store } = this.deps;
    store.me = user;
    this.db = volatileDb();
    const claim = this.stopping.then(() => mine === this.session && this.claimDisk(user.id, mine)).catch(() => false);
    this.opening = claim.then((claimed) => {
      if (claimed && mine === this.session) this.db = this.deps.db;
    });
    const claimed = await claim;
    await this.opening;
    if (mine !== this.session) return false;
    const { db } = this;
    const files = claimed ? this.deps.files
      : { ...this.deps.files, keep: () => Promise.reject(new Error('Nothing can be saved now')) };
    this.outbox = new Outbox({
      db, files,
      upload: (entry, file, signal) => this.upload(entry, file, signal),
      post: (entry) => this.post(entry),
      onChange: (chatId, entries) => store.setPending(chatId, entries),
      onUnsaved: () => this.deps.onUnsaved?.(),
      onSent: (entry, message, remaining) => {
        store.setUpload(entry.clientId, null);
        store.confirmSent(entry.chatId, entry.clientId, message, remaining);
        this.saveChat(entry.chatId);
        this.saveHome();
      },
    });
    for (const [chatId, message] of this.early.splice(0)) this.outbox.enqueue(chatId, message);
    this.sweeper = setInterval(() => {
      const swept = store.sweepExpired();
      for (const chatId of swept) this.saveChat(chatId);
      if (swept.length > 0) this.saveHome();
      store.sweepTyping();
    }, 2000);
    const [home, drafts] = await Promise.all([
      db.get<HomePayloadV2>('home'), db.entries<Draft>('draft:'),
    ]);
    if (mine !== this.session) return false;
    for (const [key, draft] of drafts) {
      const chatId = Number(key.slice(6));
      if (!store.getDraft(chatId).text) store.setDraft(chatId, draft);
    }
    if (home && !store.getHome().loaded) store.applyHome(fullHome(home), false);
    this.outbox.kick();
    void this.loadHome();
    return claimed;
  }

  /** Makes the disk this user's. Wipes it only for a chosen logout or another owner, never because a read failed. */
  private async claimDisk(userId: number, mine: number): Promise<boolean> {
    const { db } = this.deps;
    let owner = await db.read<number>('owner');
    for (let i = 0; i < 2 && !owner.read; i++) {
      await new Promise((resolve) => setTimeout(resolve, this.deps.ownerRetryMs ?? 300));
      if (mine !== this.session) return false;
      owner = await db.read<number>('owner');
    }
    if (!owner.read || mine !== this.session) return false;
    if ((owner.value !== null && owner.value !== userId) || (await this.deps.wipe?.pending())) {
      if (!(await this.wipeDisk()) || mine !== this.session) return false;
    } else if (owner.value === userId) {
      return true;
    } else if ((await db.entries('')).length > 0) {
      await db.clear(); // written late by a session that was already over
    }
    return mine === this.session && db.save('owner', userId);
  }

  /**
   * Ends the session and forgets everything in memory. With `wipe` (a chosen logout) nothing readable stays on the
   * device; without it the disk keeps the data for the same account, and start() wipes it for any other.
   */
  stop(wipe: boolean): Promise<void> {
    // The last words of a draft. The values are read now, before the store forgets them.
    const mine = this.store.me?.id;
    const last = wipe || this.db !== this.deps.db ? [] : [...this.saves].map(([key, { value }]) => [key, value()] as const);
    this.session += 1;
    this.early = [];
    this.db = volatileDb();
    this.outbox?.stop();
    this.outbox = null;
    if (this.sweeper) clearInterval(this.sweeper);
    this.sweeper = null;
    for (const { timer } of this.saves.values()) clearTimeout(timer);
    for (const timer of [...this.deliveredTimers.values(), ...this.retrying.values()]) clearTimeout(timer);
    for (const { stop } of this.typingSent.values()) clearTimeout(stop);
    for (const map of [this.saves, this.deliveredTimers, this.typingSent, this.readSent, this.deliveredSent, this.retrying, this.tries,
      this.hydrating, this.loads]) map.clear();
    this.homeLoad = null;
    this.homeAgain = false;
    this.recent = [];
    this.stale.clear();
    this.unmark.clear();
    this.store.reset();
    this.stopping = this.stopping.then(async () => {
      if (wipe) await this.wipeDisk();
      // Another tab may have logged out and emptied the disk: then nothing goes back.
      else if (last.length > 0 && (await this.deps.db.read<number>('owner')).value === mine) {
        for (const [key, value] of last) await this.deps.db.set(key, value);
      }
    }).catch(() => undefined);
    return this.stopping;
  }

  /** Signed out at start: finishes a wipe that closing the app has interrupted. */
  finishWipe(): Promise<void> {
    this.stopping = this.stopping.then(async () => {
      if (await this.deps.wipe?.pending()) await this.wipeDisk();
    }).catch(() => undefined);
    return this.stopping;
  }

  /** True when the disk is really empty. */
  private async wipeDisk(): Promise<boolean> {
    await this.deps.wipe?.begin();
    await this.deps.beforeWipe?.().catch(() => undefined);
    await this.deps.vault.clear().catch(() => undefined);
    await this.deps.files.clear().catch(() => undefined);
    await this.deps.db.clear();
    const owner = await this.deps.db.read('owner');
    if (!owner.read || owner.value !== null) return false;
    await this.deps.wipe?.done();
    return true;
  }

  private retrying = new Map<string, ReturnType<typeof setTimeout>>();
  private tries = new Map<string, number>();
  /** An answer lost while the socket stays up is asked for again, more and more slowly. */
  private again(key: string, session: number, error: unknown, run: () => void): void {
    if (!this.alive(session) || this.retrying.has(key) || !(error instanceof ApiRequestError)) return;
    if (!error.retryable && error.status !== 401) return;
    const n = (this.tries.get(key) ?? 0) + 1;
    this.tries.set(key, n);
    this.retrying.set(key, setTimeout(() => {
      this.retrying.delete(key);
      if (this.alive(session) && this.store.isOnline()) run();
    }, Math.min(60_000, (this.deps.retryMs ?? 2000) * 2 ** (n - 1))));
  }

  private alive(session: number): boolean {
    return session === this.session;
  }

  // --- Disk ------------------------------------------------------------------------
  private keepPages = true;
  /**
   * Throws away the saved copies of what the server has, for when the app cannot even draw them. Messages still to
   * send, drafts and sealed letters stay. Nothing is saved again until the app restarts: memory may hold the same fault.
   */
  async forgetPages(): Promise<void> {
    this.keepPages = false;
    const { db } = this.deps;
    const pages = await Promise.all(['home', 'chat:', 'nest:'].map((prefix) => db.entries(prefix)));
    await Promise.all(pages.flat().map(([key]) => db.remove(key)));
  }

  private saveSoon(key: string, value: () => unknown): void {
    if (!this.keepPages && !key.startsWith('draft:')) return;
    const old = this.saves.get(key);
    if (old) clearTimeout(old.timer);
    const session = this.session;
    const run = async () => {
      await this.opening;
      if (!this.alive(session)) return;
      if (this.saves.get(key)?.run !== run) return; // the chat is gone, or a newer save is waiting
      this.saves.delete(key);
      await this.db.set(key, value());
    };
    this.saves.set(key, { run, value, timer: setTimeout(() => void run(), this.deps.saveDelayMs ?? 600) });
  }

  /** Writes what is waiting. Call it when the app goes to the background. */
  async flush(): Promise<void> {
    await Promise.all([...this.saves.values()].map(({ timer, run }) => {
      clearTimeout(timer);
      return run();
    }));
  }

  private saveHome(): void {
    this.saveSoon('home', () => {
      const { conversations, incoming, outgoing, totalUnread } = this.store.getHome();
      return { conversations, incoming, outgoing, totalUnread };
    });
  }

  private saveChat(chatId: number): void {
    if (!this.store.hasChat(chatId)) return;
    this.saveSoon(`chat:${chatId}`, () => {
      const { info, hasMore, firstUnreadId } = this.store.getChat(chatId);
      const all = this.store.getServerMessages(chatId);
      const messages = all.slice(-CACHED_MESSAGES);
      return { ...info, messages, hasMore: hasMore || all.length > messages.length, firstUnreadId };
    });
  }

  private hydrate(chatId: number): Promise<void> {
    if (this.store.hasChat(chatId)) return Promise.resolve();
    let pending = this.hydrating.get(chatId);
    if (!pending) {
      const session = this.session;
      pending = this.opening.then(() => this.db.get<ChatStateV2>(`chat:${chatId}`)).then((cached) => {
        if (cached && this.alive(session) && !this.store.hasChat(chatId)) {
          this.store.applyChat(fullChat(cached), 'cache');
          this.stale.add(chatId);
        }
      }).finally(() => {
        if (this.hydrating.get(chatId) === pending) this.hydrating.delete(chatId);
      });
      this.hydrating.set(chatId, pending);
    }
    return pending;
  }

  // --- Home --------------------------------------------------------------------------
  loadHome(): Promise<void> {
    if (this.homeLoad) {
      // Something changed while the answer was on its way: ask once more afterwards.
      this.homeAgain = true;
      return this.homeLoad;
    }
    const session = this.session;
    this.store.patchHome({ refreshing: true });
    const run: Promise<void> = this.deps.api.request<HomePayloadV2>('/api/home')
      .then((home) => {
        if (!this.alive(session)) return;
        this.tries.delete('home');
        this.store.applyHome(home);
        this.saveHome();
        for (const c of home.conversations) {
          if (c.lastMessage && c.unread > 0 && c.lastMessage.userId !== this.store.me?.id && c.lastMessage.id > (c.deliveredId ?? 0)) this.delivered(c.chatId, c.lastMessage.id);
        }
        void this.warm(home);
      })
      .catch((error: unknown) => {
        if (this.alive(session)) this.store.patchHome({ refreshing: false, error });
        this.again('home', session, error, () => void this.loadHome());
      })
      .finally(() => {
        if (this.homeLoad !== run) return;
        this.homeLoad = null;
        if (this.homeAgain) {
          this.homeAgain = false;
          void this.loadHome();
        }
      });
    this.homeLoad = run;
    return run;
  }

  /** Refreshes the cached copy of recent chats, one by one, only where it is out of date. */
  private async warm(home: HomePayloadV2): Promise<void> {
    const session = this.session;
    for (const { chatId, lastMessage } of home.conversations.slice(0, WARM_CHATS)) {
      if (!this.alive(session) || !this.store.isOnline()) return;
      if (this.open.has(chatId)) continue;
      const newest = this.store.hasChat(chatId)
        ? this.store.getServerMessages(chatId).at(-1)?.id
        : (await this.db.get<ChatStateV2>(`chat:${chatId}`))?.messages.at(-1)?.id;
      if (!this.alive(session)) return;
      if (lastMessage && newest !== lastMessage.id) await this.loadChat(chatId);
    }
    this.trimMemory();
  }

  private trimMemory(): void {
    const keep = new Set([...this.open.keys(), ...this.recent.slice(0, KEEP_IN_MEMORY)]);
    for (const chatId of this.store.chatIds()) {
      if (keep.has(chatId) || this.saves.has(`chat:${chatId}`) || (this.outbox?.list(chatId).length ?? 0) > 0) continue;
      this.store.dropChat(chatId);
    }
  }

  // --- Chats ---------------------------------------------------------------------------
  /** A screen shows this chat. Returns the function to call when it goes away. */
  /** Everything was read: the "new messages" line must not be there the next time. */
  private forgetReadLine(chatId: number): void {
    const { firstUnreadId } = this.store.getChat(chatId);
    if (firstUnreadId === null || (this.readSent.get(chatId) ?? 0) < firstUnreadId) return;
    this.store.patchChat(chatId, { firstUnreadId: null });
    this.saveChat(chatId);
  }

  openChat(chatId: number): () => void {
    this.open.set(chatId, (this.open.get(chatId) ?? 0) + 1);
    this.recent = [chatId, ...this.recent.filter((id) => id !== chatId)];
    void this.loadChat(chatId);
    return () => {
      const left = (this.open.get(chatId) ?? 1) - 1;
      if (left > 0) this.open.set(chatId, left);
      else {
        this.open.delete(chatId);
        this.forgetReadLine(chatId);
      }
      this.stopTyping(chatId);
    };
  }

  loadChat(chatId: number): Promise<void> {
    const running = this.loads.get(chatId);
    if (running) return running;
    const session = this.session;
    const run = (async () => {
      this.store.patchChat(chatId, { loading: true });
      await this.hydrate(chatId);
      if (!this.alive(session)) return;
      try {
        this.store.beginLoad(chatId);
        const state = await this.deps.api.request<ChatStateV2>(`/api/chats/${chatId}`);
        if (!this.alive(session)) return;
        const { gapAfter } = this.store.applyChat(state, 'server');
        if (gapAfter !== null) await this.fillGap(chatId, gapAfter, state.messages[0].id, session);
        if (!this.alive(session)) return;
        this.tries.delete(`chat:${chatId}`);
        this.store.patchChat(chatId, { loading: false });
        this.saveChat(chatId);
        if (this.open.has(chatId) && this.stale.delete(chatId)) await this.recheckOlder(chatId, state.messages[0]?.id, session);
      } catch (error) {
        if (!this.alive(session)) return;
        if (isGone(error)) this.forgetChat(chatId);
        this.store.patchChat(chatId, { loading: false, error });
        this.again(`chat:${chatId}`, session, error, () => { if (this.open.has(chatId)) void this.reloadChat(chatId); });
      }
    })().finally(() => {
      if (this.loads.get(chatId) === run) this.loads.delete(chatId);
    });
    this.loads.set(chatId, run);
    return run;
  }

  /** After a long absence: fetches what lies between the old history and the newest page. */
  private async fillGap(chatId: number, after: number, until: number, session: number): Promise<void> {
    let cursor = after;
    try {
      for (let page = 0; page < 5; page++) {
        const { messages, hasMore } = await this.deps.api.request<Page>(`/api/chats/${chatId}/messages?after=${cursor}`);
        if (!this.alive(session)) return;
        this.store.upsert(chatId, messages, false);
        cursor = messages.at(-1)?.id ?? until;
        if (!hasMore || cursor >= until) return;
      }
    } catch {
      // handled below
    }
    // Better to load history again on scroll than to hide a hole in the conversation.
    if (this.alive(session)) this.store.trimBefore(chatId, until);
  }

  /** The newest page is fresh by now; this brings the one before it, kept from the cache, up to date too. */
  private async recheckOlder(chatId: number, before: number | undefined, session: number): Promise<void> {
    if (!before || (this.store.getServerMessages(chatId)[0]?.id ?? before) >= before) return;
    try {
      const page = await this.deps.api.request<Page>(`/api/chats/${chatId}/messages?before=${before}`);
      if (!this.alive(session)) return;
      this.store.applyOlder(chatId, page.messages, before, page.hasMore);
      this.saveChat(chatId);
      if (page.hasMore) await this.recheckOlder(chatId, page.messages[0]?.id, session);
    } catch {
      this.stale.add(chatId);
    }
  }

  async loadOlder(chatId: number, limit?: number): Promise<void> {
    const view = this.store.getChat(chatId);
    const oldest = this.store.getServerMessages(chatId)[0]?.id;
    if (!view.hasMore || view.loadingOlder || !oldest) return;
    const session = this.session;
    this.store.patchChat(chatId, { loadingOlder: true });
    try {
      const page = await this.deps.api.request<Page>(`/api/chats/${chatId}/messages?before=${oldest}${limit ? `&limit=${limit}` : ''}`);
      if (!this.alive(session)) return;
      // The history may have been reloaded meanwhile; then this page no longer joins up.
      if (this.store.getServerMessages(chatId)[0]?.id === oldest) {
        this.store.upsert(chatId, page.messages, false);
        this.store.patchChat(chatId, { hasMore: page.hasMore });
        this.saveChat(chatId);
      }
    } finally {
      if (this.alive(session)) this.store.patchChat(chatId, { loadingOlder: false });
    }
  }

  /** Loads history until a message is present (search results, quoted replies). */
  async loadUntil(chatId: number, messageId: number): Promise<boolean> {
    const has = () => this.store.getServerMessages(chatId).some((m) => m.id === messageId);
    await this.loadChat(chatId);
    for (let page = 0; page < 500 && !has(); page++) {
      const oldest = this.store.getServerMessages(chatId)[0]?.id ?? 0;
      if (!this.store.getChat(chatId).hasMore || oldest <= messageId) break;
      try {
        await this.loadOlder(chatId, 200);
      } catch {
        break;
      }
      if ((this.store.getServerMessages(chatId)[0]?.id ?? 0) >= oldest) break;
    }
    return has();
  }

  /** Left, removed or deleted: takes the chat off the screen and off the disk. */
  forgetChat(chatId: number): void {
    const waiting = this.saves.get(`chat:${chatId}`);
    if (waiting) clearTimeout(waiting.timer);
    this.saves.delete(`chat:${chatId}`);
    for (const entry of this.outbox?.list(chatId) ?? []) void this.outbox?.discard(entry.clientId);
    this.store.dropChat(chatId);
    this.store.removeConversation(chatId);
    for (const key of ['chat', 'nest', 'draft']) void this.db.remove(`${key}:${chatId}`);
    this.saveHome();
  }

  // --- Sending -----------------------------------------------------------------------------
  send(chatId: number, message: OutgoingMessage): string | null {
    this.stopTyping(chatId);
    if (!this.outbox && this.store.me) this.early.push([chatId, message]);
    return this.outbox?.enqueue(chatId, message) ?? null;
  }

  private async upload(entry: OutboxEntry, file: OutboxAttachment, signal: AbortSignal): Promise<number> {
    this.store.setUpload(entry.clientId, 0);
    const path = file.kind === 'voice' ? '/api/media/voice' : `/api/media?kind=${file.kind}`;
    const { media } = await this.deps.api.upload<{ media: { id?: number; mediaId?: number } }>(
      path, () => this.deps.buildForm(file),
      { signal, onProgress: (value) => this.store.setUpload(entry.clientId, value) },
    );
    const id = media.mediaId ?? media.id;
    if (!id) throw new ApiRequestError('common.server', 'Upload without an id', 500);
    return id;
  }

  private async post(entry: OutboxEntry): Promise<MessageV2> {
    const file = entry.attachment;
    // A version 1 server ignores what it does not know: a postcard would arrive at once as a plain message.
    if (entry.postcard || entry.poll) {
      await this.deps.api.request('/api/me');
      if (this.deps.api.isOldServer()) throw new ApiRequestError('common.unsupported', 'Not known to this server', 404);
    }
    const { message } = await this.deps.api.request<{ message: MessageV2 }>(`/api/chats/${entry.chatId}/messages`, {
      method: 'POST',
      body: {
        clientId: entry.clientId,
        ...(entry.content ? { content: entry.content } : {}),
        ...(entry.sticker ? { sticker: entry.sticker } : {}),
        ...(entry.replyTo ? { replyToId: entry.replyTo.id } : {}),
        ...(entry.mentions.length ? { mentions: entry.mentions } : {}),
        ...(entry.poll ? { poll: entry.poll } : {}),
        ...(entry.postcard ? { postcard: entry.postcard } : {}),
        ...(file?.mediaId ? (file.kind === 'voice' ? { voiceId: file.mediaId } : { mediaId: file.mediaId }) : {}),
      },
    });
    return message;
  }

  // --- Read, delivered, typing ---------------------------------------------------------------
  /** Marks everything up to the newest message as read. Safe to call often. */
  markRead(chatId: number): void {
    const settings = this.store.getConversation(chatId)?.settings;
    if (settings?.markedUnread) {
      const cleared = { ...settings, markedUnread: false };
      this.store.updateConversation(chatId, (c) => ({ ...c, settings: cleared }));
      this.store.patchInfo(chatId, { settings: cleared });
      this.saveHome();
      this.sendUnmark(chatId);
    }
    const last = this.store.getServerMessages(chatId).at(-1)?.id ?? 0;
    if (last === 0 || (this.readSent.get(chatId) ?? 0) >= last) return;
    const { info } = this.store.getChat(chatId);
    if (info && info.rawStatus !== 'accepted') return;
    this.store.updateConversation(chatId, (c) => (c.unread === 0 ? c : { ...c, unread: 0 }));
    this.saveHome();
    this.sendRead(chatId, last);
  }

  private sendRead(chatId: number, last: number): void {
    const { session } = this;
    const key = `read:${chatId}`;
    this.readSent.set(chatId, last);
    if (this.homeLoad) this.homeAgain = true; // that list may still count these as unread
    void this.deps.api.request(`/api/chats/${chatId}/read`, { method: 'POST', body: { lastMessageId: last } }).then(() => this.tries.delete(key), (error: unknown) => {
      if (!this.alive(session) || this.readSent.get(chatId) !== last) return;
      this.readSent.delete(chatId);
      this.again(key, session, error, () => { if (!this.readSent.has(chatId)) this.sendRead(chatId, last); });
    });
  }

  /** The network may be back: a short break does not even close the socket. */
  sendWaiting(): void {
    this.outbox?.kick();
    for (const chatId of this.unmark) {
      if (this.store.getConversation(chatId)?.settings.markedUnread) this.unmark.delete(chatId); // marked again since
      else this.sendUnmark(chatId);
    }
  }

  private sendUnmark(chatId: number): void {
    this.unmark.add(chatId);
    void this.deps.api.request(`/api/chats/${chatId}/settings`, { method: 'PATCH', body: { markedUnread: false } })
      .then(() => this.unmark.delete(chatId), (error) => { if (isGone(error)) this.unmark.delete(chatId); });
  }

  private delivered(chatId: number, messageId: number): void {
    if ((this.deliveredSent.get(chatId) ?? 0) >= messageId) return;
    this.deliveredSent.set(chatId, messageId);
    if (this.deliveredTimers.has(chatId)) return;
    // A burst of messages needs one receipt.
    this.deliveredTimers.set(chatId, setTimeout(() => {
      this.deliveredTimers.delete(chatId);
      const lastMessageId = this.deliveredSent.get(chatId);
      void this.deps.api.request(`/api/chats/${chatId}/delivered`, { method: 'POST', body: { lastMessageId } })
        .catch(() => this.deliveredSent.delete(chatId));
    }, 400));
  }

  /** Call on every keystroke; the server hears about it at most every 2.5 seconds. */
  typing(chatId: number): void {
    const old = this.typingSent.get(chatId);
    if (old) clearTimeout(old.stop);
    const due = !old || Date.now() - old.at > 2500;
    this.typingSent.set(chatId, {
      at: due ? Date.now() : old.at, stop: setTimeout(() => this.stopTyping(chatId), 3500),
    });
    if (due) this.sendTyping(chatId, true);
  }

  stopTyping(chatId: number): void {
    const old = this.typingSent.get(chatId);
    if (!old) return;
    clearTimeout(old.stop);
    this.typingSent.delete(chatId);
    this.sendTyping(chatId, false);
  }

  private sendTyping(chatId: number, typing: boolean): void {
    void this.deps.api.request(`/api/chats/${chatId}/typing`, { method: 'POST', body: { typing } }).catch(() => undefined);
  }

  // --- Nest and drafts --------------------------------------------------------------------------
  async loadNest(chatId: number): Promise<void> {
    const session = this.session;
    if (!this.store.getNest(chatId)) {
      await this.opening;
      const cached = await this.db.get<NestPayload>(`nest:${chatId}`);
      if (cached && this.alive(session) && !this.store.getNest(chatId)) this.store.setNest(chatId, cached);
    }
    const nest = await this.deps.api.request<NestPayload>(`/api/chats/${chatId}/nest`);
    if (!this.alive(session)) return;
    this.store.setNest(chatId, nest);
    this.setPigeon(chatId, nest.pigeon);
    this.saveNest(chatId);
  }

  private saveNest(chatId: number): void {
    this.saveSoon(`nest:${chatId}`, () => this.store.getNest(chatId));
  }

  private setPigeon(chatId: number, pigeon: PigeonState | null): void {
    this.store.patchInfo(chatId, { pigeon });
    this.store.updateConversation(chatId, (c) => ({ ...c, pigeon }));
    const nest = this.store.getNest(chatId);
    if (nest && nest.pigeon !== pigeon) {
      this.store.setNest(chatId, { ...nest, pigeon, progress: pigeon ? nest.progress : null });
      this.saveNest(chatId);
    }
    this.saveChat(chatId);
    this.saveHome();
  }

  setDraft(chatId: number, draft: Draft): void {
    this.store.setDraft(chatId, draft);
    this.saveSoon(`draft:${chatId}`, () => this.store.getDraft(chatId));
  }

  // --- Events ---------------------------------------------------------------------------------------
  handle(event: RealtimeEvent): void {
    const { store } = this;
    // The list being loaded may be older than this.
    if (this.homeLoad && ['message:new', 'message:updated', 'chat:read'].includes(event.type)) this.homeAgain = true;
    switch (event.type) {
      case 'hello':
        setServerTime(event.now);
        return;
      case 'ws:connected':
        store.setOnline(true);
        this.readSent.clear();
        void this.loadHome();
        for (const chatId of this.open.keys()) void this.reloadChat(chatId);
        this.sendWaiting();
        return;
      case 'ws:disconnected':
        store.setOnline(false);
        for (const chatId of store.chatIds()) this.stale.add(chatId);
        return;
      case 'message:new':
        void this.onMessage(event.chatId, event.message as MessageV2);
        return;
      case 'message:updated':
        store.replace(event.chatId, event.message as MessageV2);
        this.saveChat(event.chatId);
        this.saveHome();
        return;
      case 'postcard:landed':
        store.replace(event.chatId, event.message);
        this.saveChat(event.chatId);
        return;
      case 'message:removed': {
        store.removeMessage(event.chatId, event.messageId);
        this.saveChat(event.chatId);
        // A disappearing message may have left the list already: then the last one there is older, or missing.
        const chat = store.getConversation(event.chatId);
        if (chat && (chat.unread > 0 || (chat.lastMessage?.id ?? 0) <= event.messageId)) void this.loadHome();
        return;
      }
      case 'typing':
        if (event.userId !== store.me?.id) store.setTyping(event.chatId, event.userId, event.typing);
        return;
      case 'chat:read':
        store.markReceipt(event.chatId, event.userId, 'read', event.lastReadMessageId);
        if (event.userId === store.me?.id) {
          // Read on another device.
          store.updateConversation(event.chatId, (c) =>
            (c.unread > 0 && (c.lastMessage?.id ?? 0) <= event.lastReadMessageId ? { ...c, unread: 0 } : c));
          if ((store.getConversation(event.chatId)?.unread ?? 0) > 0) void this.loadHome(); // read only in part
        }
        return;
      case 'chat:delivered':
        store.markReceipt(event.chatId, event.userId, 'delivered', event.deliveredMessageId);
        return;
      case 'chat:updated':
      case 'chat:members':
        void this.loadHome();
        if (this.open.has(event.chatId)) void this.reloadChat(event.chatId);
        return;
      case 'chat:removed':
        this.forgetChat(event.chatId);
        store.patchChat(event.chatId, { error: new ApiRequestError('chat.not_found', 'Not found', 404) });
        void this.loadHome();
        return;
      case 'chat:settings':
        store.patchInfo(event.chatId, { settings: event.settings });
        store.updateConversation(event.chatId, (c) => ({ ...c, settings: event.settings }));
        this.saveHome();
        return;
      case 'chat:pinned':
        store.patchInfo(event.chatId, { pinned: event.pinned as MessageV2 | null });
        this.saveChat(event.chatId);
        return;
      case 'chat:disappearing':
        store.patchInfo(event.chatId, { disappearingSeconds: event.seconds });
        store.updateConversation(event.chatId, (c) => ({ ...c, disappearingSeconds: event.seconds }));
        this.saveChat(event.chatId);
        return;
      case 'presence':
        store.setPresence(event.userId, { online: event.online, lastSeenAt: event.lastSeenAt });
        return;
      case 'pigeon:updated':
        this.setPigeon(event.chatId, event.pigeon);
        return;
      case 'pigeon:progress': {
        const nest = store.getNest(event.chatId);
        if (nest) {
          store.setNest(event.chatId, { ...nest, progress: event.progress });
          this.saveNest(event.chatId);
        }
        return;
      }
      default: // hello, pong, petting and secret chats are for screens, through useRealtime()
    }
  }

  /** A reload asked for by an event, or by a new connection, must see what came before it, so it cannot reuse one already in flight. */
  private async reloadChat(chatId: number): Promise<void> {
    const session = this.session;
    await this.loads.get(chatId);
    if (!this.alive(session)) return;
    await this.loadChat(chatId);
  }

  private async onMessage(chatId: number, message: MessageV2): Promise<void> {
    const { store } = this;
    const session = this.session;
    const mine = message.userId !== null && message.userId === store.me?.id;
    const previousLast = store.getConversation(chatId)?.lastMessage?.id ?? 0;
    const watching = this.deps.realtime.getActiveFocus() === chatId;
    if (!store.noteLastMessage(chatId, message, mine || watching || message.authorKind === 'system' ? 0 : 1)) void this.loadHome();
    this.saveHome();
    if (message.userId !== null) store.setTyping(chatId, message.userId, false);
    if (!mine) this.delivered(chatId, message.id);

    if (!store.hasChat(chatId) && !this.loads.has(chatId)) await this.hydrate(chatId);
    if (!this.alive(session)) return;
    const known = store.getServerMessages(chatId);
    // Appending to a cached copy is right only if nothing is missing in between.
    const joined = store.isJoined(chatId) || this.loads.has(chatId) || known.at(-1)?.id === previousLast;
    if (store.hasChat(chatId) && !joined) {
      void this.loadChat(chatId);
      return;
    }
    if (store.hasChat(chatId) || this.loads.has(chatId)) {
      store.upsert(chatId, [message]);
      this.saveChat(chatId);
    }
  }
}
