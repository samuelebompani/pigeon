// Secret chats as the screens see them. Talks to the server, keeps what is on show in memory, and leaves every
// key to session.ts. One instance per signed-in person; see create.ts.
import type { SecretChatInfo, SecretEnvelope } from '@pigeon/shared';
import { SecretError, toSecretError } from './errors';
import type { SecretPlatform, SecretTransport } from './platform';
import { ForwardKeys } from './protocol';
import { nameOf, SecretSessions, type Change, type ChatSummary, type SecretMessage, type VerifiedName } from './session';

/**
 * incoming: they asked, accept or decline. outgoing: waiting for them. open: letters can be sent.
 * elsewhere: lives on another device of mine. lost: was on this device, but its keys are gone. closed: over.
 * unavailable: belongs to this device, whose storage does not work right now. It may be back after a restart.
 */
export type SecretChatStatus = 'incoming' | 'outgoing' | 'open' | 'elsewhere' | 'lost' | 'unavailable' | 'closed';

export type SecretChatView = {
  chatId: number;
  partner: SecretChatInfo['partner'];
  status: SecretChatStatus;
  createdAt: string;
  /** 60 digits, once both keys are known. Show with formatSafetyNumber. */
  safetyNumber: string | null;
  verified: boolean;
  /** What they were called when the numbers were compared. Set only while `verified`. */
  verifiedAs: VerifiedName | null;
  /** Verified, but under another name: show "verified as X, now called Y". Verifying again takes the new name. */
  renamedSinceVerified: boolean;
  /** The server later showed other keys: sending is blocked, the way out is a new chat. */
  keysChanged: boolean;
  unread: number;
  /** Letters written by them that never arrived (some may still come). */
  missing: number;
  /** Letters that arrived but did not open. */
  unreadable: number;
  last: SecretMessage | null;
};

type RealtimeLike = { type: string; chat?: unknown; envelope?: unknown; chatId?: unknown };

const NO_MESSAGES: readonly SecretMessage[] = Object.freeze([]);
const PAGE = 200;
/** Letters opened, saved and acknowledged in one go, before the screen gets a turn. */
const BATCH = 10;
const RETRY_FIRST_MS = 2000;
const RETRY_MAX_MS = 60_000;
/** The other side closed it, or it is gone from the server: nothing can follow. */
const OVER = new Set(['secret.closed', 'secret.not_found']);

const defaultLater = (ms: number, run: () => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export const formatSafetyNumber = (digits: string) => digits.match(/\d{5}/g)?.join(' ') ?? '';

export class SecretChats {
  private readonly sessions: SecretSessions;
  private readonly infos = new Map<number, SecretChatInfo>();
  private readonly summaries = new Map<number, ChatSummary>();
  /** All texts of a chat, only while a screen shows it. The last text of every chat is also in `summaries`. */
  private readonly texts = new Map<number, readonly SecretMessage[]>();
  /** How many screens show a chat. */
  private readonly watching = new Map<number, number>();
  private readonly closing = new Set<number>();
  private readonly listeners = new Set<() => void>();
  private readonly queued = new Map<string, Promise<unknown>>();
  private readonly retries = new Map<number, { cancel: () => void; wait: number }>();
  /** Letters written by this instance and not posted yet, to recognise a counter that was already spent. */
  private readonly unposted = new Set<string>();
  private views: readonly SecretChatView[] = [];
  private problem: SecretError | null = null;
  /** Chats whose saved state could not be read, as opposed to not being there. */
  private readonly unreadable = new Set<number>();
  private stopTabs: (() => void) | undefined;
  private stopped = false;

  constructor(private readonly platform: SecretPlatform, private readonly api: SecretTransport, private readonly myId: number) {
    this.sessions = new SecretSessions(platform, myId);
    this.stopTabs = platform.tabs?.listen((chatId) => void this.reload(chatId).catch(() => undefined));
  }

  // --- For the screens (both getters are stable between changes, as useSyncExternalStore needs) ---------------
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getChats = (): readonly SecretChatView[] => this.views;
  getChat = (chatId: number): SecretChatView | null => this.views.find((v) => v.chatId === chatId) ?? null;
  /** Empty until openChat has resolved. */
  getMessages = (chatId: number): readonly SecretMessage[] => this.texts.get(chatId) ?? NO_MESSAGES;

  /**
   * `secret.storage` while this device cannot save. Nothing is sent or acknowledged meanwhile, so letters wait on
   * the server. Show it: new letters stop appearing. Changes are announced through subscribe.
   */
  getProblem = (): SecretError | null => this.problem;

  /** Loads what is on this device, then asks the server. Resolves when offline, rejects when it cannot save. */
  async start(): Promise<void> {
    await this.watchStorage(() => this.sessions.probe()).catch(() => undefined);
    for (const id of await this.sessions.closings()) this.closing.add(id);
    for (const id of await this.sessions.chatIds()) {
      try {
        const summary = await this.sessions.summary(id);
        if (summary) this.remember(summary);
        else await this.sessions.sweep(id);
      } catch (err) {
        // One damaged chat must not hide the others.
        if (toSecretError(err).retryable) this.unreadable.add(id);
      }
    }
    this.emit();
    await this.sync().catch((err: unknown) => {
      if (!toSecretError(err).retryable) throw err;
    });
    if (this.problem) throw this.problem;
  }

  /** Call for every realtime event; the others are ignored. Never throws. */
  handleEvent = (event: RealtimeLike): void => {
    if (this.stopped) return;
    let work: Promise<unknown> | null = null;
    if (event.type === 'ws:connected') work = this.sync();
    // The other account was deleted, and the chat with it. The server is asked: the event alone proves nothing.
    if (event.type === 'chat:removed' && typeof event.chatId === 'number' && this.getChat(event.chatId)) work = this.checkGone(event.chatId);
    if (event.type === 'secret:updated' && event.chat) work = this.applyAndFollow(event.chat as SecretChatInfo);
    // The envelope is only a signal. Fetching in order means an earlier one that the socket lost cannot be
    // skipped, and then destroyed by acknowledging this one.
    if (event.type === 'secret:envelope') {
      const chatId = (event.envelope as SecretEnvelope | undefined)?.chatId;
      if (typeof chatId === 'number') work = this.catchUp(chatId);
    }
    work?.catch(() => undefined);
  };

  /** Brings everything up to date: after start, after a reconnect, on pull to refresh. */
  sync(): Promise<void> {
    return this.coalesce('sync', async () => {
      this.assertRunning();
      for (const chatId of [...this.closing]) await this.finishClosing(chatId);
      const { chats } = await this.call(() => this.api.list());
      let allApplied = true;
      for (const info of chats) {
        await this.applyInfo(info).catch(() => {
          allApplied = false;
        });
      }
      // A draft may hold the only key of a chat that could not be saved just now.
      if (allApplied) await this.sessions.dropOldDrafts();
      // Every live chat is in the answer. One that is not may be newer than the answer, so each is asked for.
      const listed = new Set(chats.map((c) => c.chatId));
      for (const { chatId, status } of this.views) {
        if (status !== 'closed' && status !== 'open' && !listed.has(chatId)) await this.checkGone(chatId).catch(() => undefined);
      }
      for (const [chatId, { phase }] of [...this.summaries]) {
        if (phase !== 'open') continue;
        await this.catchUp(chatId).catch(() => undefined);
        await this.flush(chatId).catch(() => undefined);
      }
    });
  }

  // --- Opening and closing -------------------------------------------------------------------------------
  async request(username: string): Promise<SecretChatView> {
    this.assertRunning();
    const publicKey = await this.sessions.createDraft(username);
    let info: SecretChatInfo;
    try {
      info = (await this.call(() => this.api.request(username, publicKey))).chat;
    } catch (err) {
      // After a lost answer the server may have the chat: the draft stays, and the next sync finds out.
      if (!toSecretError(err).retryable) await this.sessions.dropDraft(publicKey);
      throw err;
    }
    await this.applyInfo(info);
    return this.mustView(info.chatId);
  }

  async accept(chatId: number): Promise<SecretChatView> {
    this.assertRunning();
    const info = this.infos.get(chatId);
    if (!info || info.requestedByMe) throw new SecretError('secret.not_found');
    const publicKey = await this.sessions.prepareAccept(info);
    try {
      await this.applyInfo((await this.call(() => this.api.accept(chatId, publicKey))).chat);
    } catch (err) {
      const error = toSecretError(err);
      if (error.retryable) throw error; // accept again: it uses the same key
      if (error.code !== 'secret.already_accepted') {
        await this.sessions.destroy(chatId);
        if (OVER.has(error.code)) await this.over(chatId);
        throw error;
      }
      // Either our first try did arrive, or another device was faster. The keys on the server tell.
      const { chats } = await this.call(() => this.api.list());
      const now = chats.find((c) => c.chatId === chatId);
      if (now) await this.applyInfo(now);
      if (this.getChat(chatId)?.status !== 'open') throw error;
    }
    void this.catchUp(chatId).catch(() => undefined);
    return this.mustView(chatId);
  }

  /** Also declines a request. The keys and texts here are gone when this resolves, even without a network. */
  async close(chatId: number): Promise<void> {
    this.assertRunning();
    // With a broken storage it can still be closed, but only if the server hears it now.
    const remembered = await this.sessions.rememberClosing(chatId).then(() => true, () => false);
    this.closing.add(chatId);
    await this.sessions.destroy(chatId);
    this.forget(chatId);
    this.changed(chatId);
    await this.finishClosing(chatId);
    if (!remembered && this.closing.has(chatId)) throw new SecretError('secret.storage', true);
  }

  private async finishClosing(chatId: number): Promise<void> {
    try {
      await this.call(() => this.api.close(chatId));
    } catch (err) {
      if (toSecretError(err).code !== 'secret.not_found') return; // tried again at the next sync
    }
    const info = this.infos.get(chatId);
    if (info) this.infos.set(chatId, { ...info, status: 'closed' });
    this.closing.delete(chatId);
    await this.sessions.forgetClosing(chatId).catch(() => undefined); // at worst it is closed twice
    this.emit();
  }

  /** Logout: destroys every key and text of this person on this device. The instance is finished afterwards. */
  async destroyAll(): Promise<void> {
    this.stop();
    this.infos.clear();
    this.summaries.clear();
    this.texts.clear();
    this.closing.clear();
    this.emit();
    await this.sessions.destroyAll();
  }

  /** Stops timers and listeners and keeps the data, for example when the app reloads. */
  stop(): void {
    this.stopped = true;
    this.stopTabs?.();
    this.stopTabs = undefined;
    for (const { cancel } of this.retries.values()) cancel();
    this.retries.clear();
  }

  // --- Letters ----------------------------------------------------------------------------------------------
  /** Loads the texts for getMessages. Call leaveChat once for every call, also when this one fails. */
  async openChat(chatId: number): Promise<readonly SecretMessage[]> {
    this.assertRunning();
    this.watching.set(chatId, (this.watching.get(chatId) ?? 0) + 1);
    return this.loadTexts(chatId);
  }

  private async loadTexts(chatId: number): Promise<readonly SecretMessage[]> {
    const messages = await this.sessions.messages(chatId);
    if (this.stopped) return NO_MESSAGES;
    if (!this.watching.has(chatId)) return messages; // the screen went away meanwhile
    this.texts.set(chatId, messages);
    this.emit();
    return messages;
  }

  /** Drops the texts from memory when the screen goes away. They stay, encrypted, on the device. */
  leaveChat(chatId: number): void {
    const left = (this.watching.get(chatId) ?? 0) - 1;
    if (left > 0) {
      this.watching.set(chatId, left);
      return;
    }
    this.watching.delete(chatId);
    this.texts.delete(chatId);
  }

  /** Resolves once the letter is saved, before it is delivered: watch `state` go from sending to sent. */
  async send(chatId: number, text: string): Promise<SecretMessage> {
    this.assertRunning();
    this.assertOpen(chatId);
    return this.posted(await this.watchStorage(() => this.sessions.write(chatId, text)));
  }

  private posted(change: Change): SecretMessage {
    const { chatId } = change.summary;
    const [message] = change.messages;
    this.unposted.add(`${chatId}:${message.id}`);
    this.applyChange(change);
    void this.flush(chatId).catch(() => undefined);
    return message;
  }

  /** Writes a failed letter again, as a new letter with a new key. */
  async retry(chatId: number, messageId: number): Promise<SecretMessage | null> {
    this.assertRunning();
    this.assertOpen(chatId);
    const change = await this.watchStorage(() => this.sessions.rewrite(chatId, messageId));
    if (!change) return null;
    const shown = this.texts.get(chatId);
    if (shown) this.texts.set(chatId, shown.filter((m) => m.id !== messageId));
    return this.posted(change);
  }

  async markRead(chatId: number): Promise<void> {
    if (this.summaries.get(chatId)?.unread) this.show(await this.sessions.markRead(chatId));
  }

  /** After the two people compared the safety number outside the app. */
  async setVerified(chatId: number, verified: boolean): Promise<void> {
    this.assertRunning();
    const partner = this.getChat(chatId)?.partner;
    if (!partner) throw new SecretError('secret.not_found');
    this.show(await this.sessions.setVerified(chatId, verified ? partner : null));
  }

  /** Posts what is waiting, oldest first, always the exact bytes that were saved. */
  flush(chatId: number): Promise<void> {
    return this.coalesce(`out:${chatId}`, async () => {
      for (;;) {
        if (this.stopped) return;
        const letter = await this.sessions.nextLetter(chatId);
        if (!letter) break;
        const fresh = this.unposted.delete(`${chatId}:${letter.id}`);
        let result: 'sent' | 'failed' = 'sent';
        try {
          await this.call(() => this.api.send(chatId, { counter: letter.counter, nonce: letter.nonce, ciphertext: letter.ciphertext }));
        } catch (err) {
          const error = toSecretError(err);
          if (error.retryable) {
            this.retryLater(chatId);
            return;
          }
          if (OVER.has(error.code)) return this.over(chatId);
          if (error.code === 'secret.other_device' || error.code === 'secret.signed_out') return;
          // Already delivered and destroyed there: an earlier try worked and only its answer was lost. On a first
          // try it means the storage went back in time; that letter did not leave, and retry() uses a new key.
          result = error.code === 'secret.counter_used' && !fresh ? 'sent' : 'failed';
        }
        this.applyChange(await this.sessions.settle(chatId, letter.id, result));
      }
      this.retries.get(chatId)?.cancel();
      this.retries.delete(chatId);
    });
  }

  private retryLater(chatId: number): void {
    if (this.stopped) return;
    const previous = this.retries.get(chatId);
    previous?.cancel();
    const wait = previous ? Math.min(previous.wait * 2, RETRY_MAX_MS) : RETRY_FIRST_MS;
    const cancel = (this.platform.later ?? defaultLater)(wait, () => void this.flush(chatId).catch(() => undefined));
    this.retries.set(chatId, { cancel, wait });
  }

  /** Fetches, saves, and only then tells the server it may destroy its copy. */
  catchUp(chatId: number): Promise<void> {
    return this.coalesce(`in:${chatId}`, async () => {
      let summary = await this.sessions.summary(chatId);
      if (summary && summary.phase !== 'open') {
        // They may write before we heard that they accepted.
        const { chats } = await this.call(() => this.api.list());
        const info = chats.find((c) => c.chatId === chatId);
        if (info) await this.applyInfo(info);
        summary = await this.sessions.summary(chatId);
      }
      if (!summary || summary.phase !== 'open') return;
      let { cursor, acked } = summary;
      const ahead = new ForwardKeys();
      const acknowledge = async () => {
        if (cursor <= acked) return;
        const upTo = cursor;
        await this.call(() => this.api.ack(chatId, upTo));
        await this.sessions.acknowledged(chatId, upTo);
        acked = upTo;
      };
      try {
        for (;;) {
          if (this.stopped) return;
          const from = cursor;
          const page = await this.call(() => this.api.envelopes(chatId, from));
          await acknowledge(); // from before a crash
          const letters = [...page.envelopes].sort((x, y) => x.id - y.id);
          for (let at = 0; at < letters.length; at += BATCH) {
            if (this.stopped) return;
            const change = await this.watchStorage(() => this.sessions.receive(chatId, letters.slice(at, at + BATCH), ahead));
            if (!change) return;
            this.applyChange(change);
            cursor = change.summary.cursor;
            await acknowledge();
            await breathe();
          }
          if (cursor === from || page.hasMore === false || page.envelopes.length < PAGE) return;
        }
      } catch (err) {
        if (OVER.has(toSecretError(err).code)) return this.over(chatId);
        throw err;
      } finally {
        ahead.clear();
      }
    });
  }

  // --- Inside -----------------------------------------------------------------------------------------------
  private assertRunning(): void {
    if (this.stopped) throw new SecretError('secret.signed_out');
  }

  private assertOpen(chatId: number): void {
    const status = this.getChat(chatId)?.status;
    if (status === 'closed') throw new SecretError('secret.closed');
    if (status === 'unavailable') throw new SecretError('secret.storage', true);
    if (status === 'elsewhere') throw new SecretError('secret.other_device');
    if (status === 'incoming') throw new SecretError('secret.not_accepted');
    if (status === undefined) throw new SecretError('secret.not_found');
  }

  /** Keeps `getProblem` true to the last attempt to save. */
  private async watchStorage<T>(run: () => Promise<T>): Promise<T> {
    try {
      const result = await run();
      if (this.problem) {
        this.problem = null;
        this.emit();
      }
      return result;
    } catch (err) {
      const error = toSecretError(err);
      if (error.code === 'secret.storage' && !this.problem) {
        this.problem = error;
        this.emit();
      }
      throw err;
    }
  }

  private async call<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      throw toSecretError(err);
    }
  }

  /** One run at a time across tabs, and at most one more waiting, which covers everything asked before it starts. */
  private coalesce(name: string, run: () => Promise<void>): Promise<void> {
    const waiting = this.queued.get(name);
    if (waiting) return waiting as Promise<void>;
    let started = false;
    const result = this.platform.locks.run(`pigeon-secret-net.${this.myId}.${name}`, () => {
      started = true;
      this.queued.delete(name);
      return run();
    });
    if (!started) this.queued.set(name, result);
    // A lock that was refused never ran, and must not block the next try.
    const clear = () => {
      if (!started) this.queued.delete(name);
    };
    result.then(clear, clear);
    return result;
  }

  private async applyAndFollow(info: SecretChatInfo): Promise<void> {
    const wasOpen = this.summaries.get(info.chatId)?.phase === 'open';
    await this.applyInfo(info);
    if (!wasOpen && this.summaries.get(info.chatId)?.phase === 'open') await this.catchUp(info.chatId);
  }

  private async applyInfo(info: SecretChatInfo): Promise<void> {
    if (this.stopped) return;
    const { chatId } = info;
    const before = this.infos.get(chatId);
    // Closed is final, whatever an older answer says.
    if (before?.status !== 'closed') this.infos.set(chatId, info);
    if (info.status === 'closed') return this.over(chatId);
    if (this.closing.has(chatId)) return this.emit();
    const outcome = await this.sessions.applyInfo(info);
    if (outcome === 'other_device') {
      await this.sessions.destroy(chatId);
      this.forget(chatId);
      this.changed(chatId);
    } else if (outcome) this.show(outcome);
    else this.emit();
  }

  /** For a chat the server no longer mentions. Any other answer, "not accepted yet" included, means it is there. */
  private async checkGone(chatId: number): Promise<void> {
    try {
      await this.call(() => this.api.envelopes(chatId, this.summaries.get(chatId)?.cursor ?? 0));
    } catch (err) {
      if (OVER.has(toSecretError(err).code)) await this.over(chatId);
    }
  }

  /** Both sides lose their copy when either closes. */
  private async over(chatId: number): Promise<void> {
    const info = this.infos.get(chatId) ?? this.summaries.get(chatId)?.info;
    if (info) this.infos.set(chatId, { ...info, status: 'closed' });
    const held = this.summaries.has(chatId);
    this.forget(chatId);
    this.emit();
    await this.sessions.destroy(chatId);
    if (held) this.changed(chatId);
  }

  private forget(chatId: number): void {
    this.summaries.delete(chatId);
    this.texts.delete(chatId);
    this.retries.get(chatId)?.cancel();
    this.retries.delete(chatId);
  }

  private remember(summary: ChatSummary): void {
    this.unreadable.delete(summary.chatId);
    if (this.stopped || this.closing.has(summary.chatId) || this.infos.get(summary.chatId)?.status === 'closed') return;
    this.summaries.set(summary.chatId, summary);
  }

  private show(summary: ChatSummary | null): void {
    if (!summary) return;
    this.remember(summary);
    this.changed(summary.chatId);
  }

  private applyChange(change: Change | null): void {
    if (!change) return;
    const { chatId } = change.summary;
    const shown = this.texts.get(chatId);
    if (shown && change.messages.length > 0) {
      const ids = new Set(change.messages.map((m) => m.id));
      this.texts.set(chatId, [...shown.filter((m) => !ids.has(m.id)), ...change.messages].sort((a, b) => a.id - b.id));
    }
    this.show(change.summary);
  }

  private changed(chatId: number): void {
    this.emit();
    this.platform.tabs?.post(chatId);
  }

  /** Another tab changed this chat. */
  private async reload(chatId: number): Promise<void> {
    const summary = await this.sessions.summary(chatId);
    if (summary) this.remember(summary);
    else this.forget(chatId);
    if (summary && this.texts.has(chatId)) await this.loadTexts(chatId);
    else this.emit();
  }

  private statusOf(info: SecretChatInfo, summary: ChatSummary | undefined): SecretChatStatus {
    if (info.status === 'closed' || this.closing.has(info.chatId)) return 'closed';
    if (summary) return summary.phase === 'open' ? 'open' : summary.phase === 'requested' ? 'outgoing' : 'incoming';
    if (info.status === 'pending' && !info.requestedByMe) return 'incoming';
    if (!info.thisDevice) return 'elsewhere';
    return this.problem || this.unreadable.has(info.chatId) ? 'unavailable' : 'lost';
  }

  private emit(): void {
    const ids = new Set([...this.infos.keys(), ...this.summaries.keys()]);
    this.views = [...ids].map((chatId): SecretChatView => {
      const summary = this.summaries.get(chatId);
      const info = this.infos.get(chatId) ?? (summary as ChatSummary).info;
      const verifiedAs = summary?.verifiedAs ?? null;
      const now = nameOf(info.partner);
      return {
        chatId, partner: info.partner, status: this.statusOf(info, summary), createdAt: info.createdAt,
        safetyNumber: summary?.safetyNumber ?? null, verified: verifiedAs !== null, verifiedAs,
        renamedSinceVerified: verifiedAs !== null && (verifiedAs.name !== now.name || verifiedAs.username !== now.username),
        keysChanged: summary?.keysChanged ?? false, unread: summary?.unread ?? 0, missing: summary?.missing ?? 0,
        unreadable: summary?.unreadable ?? 0, last: summary?.last ?? null,
      };
    }).sort((a, b) => when(b) - when(a) || b.chatId - a.chatId);
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // One broken screen must not stop a letter from being saved.
      }
    }
  }

  private mustView(chatId: number): SecretChatView {
    const view = this.getChat(chatId);
    if (!view) throw new SecretError('secret.closed');
    return view;
  }
}

/** By this device's clock, so that a sender cannot pin a chat to the top. */
const when = (view: SecretChatView) => view.last?.arrivedAt ?? (Date.parse(view.createdAt) || 0);
/** Lets touches, drawing and the rest of the app run. */
const breathe = () => new Promise<void>((resolve) => {
  setTimeout(resolve, 0);
});
