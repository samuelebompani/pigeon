// In-memory state. Every piece of data has a topic; components subscribe to the topics they read,
// so one event re-renders one row and not the whole list. Snapshots are immutable and keep their identity.
import type {
  ChatStateV2, ConversationV2, DeliveryState, HomePayloadV2, MessageV2, NestPayload, UserV2,
} from '@pigeon/shared';
import {
  EMPTY_HOME, isExpired, pendingMessage, replyPreview, serverNow, sortConversations, toChatMessage, totalUnread,
  type ChatInfo, type ChatMessage, type Draft, type OutboxEntry, type Presence,
} from './model';

export type Topic =
  | 'home' | 'status'
  | `conversation:${number}` | `chat:${number}` | `messages:${number}` | `keys:${number}`
  | `message:${number}:${string}` | `receipts:${number}` | `typing:${number}` | `presence:${number}`
  | `nest:${number}` | `draft:${number}` | `upload:${string}`;

export type HomeState = HomePayloadV2 & { loaded: boolean; refreshing: boolean; error: unknown };

export type ChatView = {
  /** Null until the first copy arrives from the cache or the server. */
  info: ChatInfo | null;
  loading: boolean;
  /** Set when the chat could not be loaded; cached messages may still be shown. */
  error: unknown;
  hasMore: boolean;
  loadingOlder: boolean;
  firstUnreadId: number | null;
  /** True once the server has confirmed what is on screen in this session. */
  synced: boolean;
};

type ChatEntry = {
  view: ChatView;
  server: ChatMessage[];
  pending: ChatMessage[];
  merged: ChatMessage[];
  keys: string[];
  byKey: Map<string, ChatMessage>;
  /** Ids that arrived outside a page load; a page load must not drop them. */
  live: Set<number>;
  /** Newest id held when the connection dropped: from there on something may be missing. */
  sealedAt: number | null;
  read: Record<number, number>;
  delivered: Record<number, number>;
  typing: Map<number, number>;
  typingIds: number[];
};

const EMPTY_VIEW: ChatView = {
  info: null, loading: false, error: null, hasMore: false, loadingOlder: false, firstUnreadId: null, synced: false,
};
const EMPTY_MESSAGES: ChatMessage[] = [];
const EMPTY_KEYS: string[] = [];
const EMPTY_IDS: number[] = [];
const OFFLINE: Presence = { online: false, lastSeenAt: null };
const EMPTY_DRAFT: Draft = { text: '', replyToId: null };
const EMPTY_HOME_STATE: HomeState = { ...EMPTY_HOME, loaded: false, refreshing: false, error: null };
const TYPING_MS = 6000;

export class Store {
  me: UserV2 | null = null;
  private listeners = new Map<string, Set<() => void>>();
  private home: HomeState = EMPTY_HOME_STATE;
  private chats = new Map<number, ChatEntry>();
  private presence = new Map<number, Presence>();
  private nests = new Map<number, NestPayload>();
  private drafts = new Map<number, Draft>();
  private uploads = new Map<string, number>();
  private online = false;

  // --- Subscriptions ---------------------------------------------------------
  subscribe(topic: Topic, listener: () => void): () => void {
    let set = this.listeners.get(topic);
    if (!set) this.listeners.set(topic, (set = new Set()));
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0 && this.listeners.get(topic) === set) this.listeners.delete(topic);
    };
  }

  private emit(topic: Topic): void {
    for (const listener of [...(this.listeners.get(topic) ?? [])]) listener();
  }

  /** Forgets everything (logout) and tells whoever is still mounted. */
  reset(): void {
    this.me = null;
    this.home = EMPTY_HOME_STATE;
    this.chats.clear();
    this.presence.clear();
    this.nests.clear();
    this.drafts.clear();
    this.uploads.clear();
    for (const topic of [...this.listeners.keys()]) this.emit(topic as Topic);
  }

  // --- Connection --------------------------------------------------------------
  isOnline = (): boolean => this.online;
  setOnline(online: boolean): void {
    if (this.online === online) return;
    this.online = online;
    this.emit('status');
    if (online) return;
    for (const entry of this.chats.values()) entry.sealedAt ??= entry.server.at(-1)?.id ?? 0;
    // Without a connection "online" would be a guess.
    for (const [id, value] of this.presence) if (value.online) this.setPresence(id, { ...value, online: false });
  }

  // --- Home ----------------------------------------------------------------------
  getHome = (): HomeState => this.home;
  getConversation = (chatId: number): ConversationV2 | null =>
    this.home.conversations.find((c) => c.chatId === chatId) ?? null;

  patchHome(patch: Partial<HomeState>): void {
    this.home = { ...this.home, ...patch };
    this.emit('home');
  }

  applyHome(payload: HomePayloadV2, fromServer = true): void {
    const previous = new Map(this.home.conversations.map((c) => [c.chatId, c]));
    // Unchanged rows keep their identity, so memoised rows do not render again.
    const conversations = sortConversations(payload.conversations).map((next) => {
      const old = previous.get(next.chatId);
      previous.delete(next.chatId);
      return old && JSON.stringify(old) === JSON.stringify(next) ? old : next;
    });
    this.home = {
      ...this.home, ...payload, conversations, totalUnread: totalUnread(conversations),
      ...(fromServer ? { loaded: true, refreshing: false, error: null } : { loaded: true }),
    };
    if (fromServer) {
      for (const c of conversations) if (c.partner) this.notePresence(c.partner);
    }
    this.emit('home');
    for (const c of conversations) {
      this.emit(`conversation:${c.chatId}`);
      this.emit(`receipts:${c.chatId}`);
    }
    for (const chatId of previous.keys()) this.emit(`conversation:${chatId}`);
  }

  updateConversation(chatId: number, change: (current: ConversationV2) => ConversationV2): boolean {
    const current = this.getConversation(chatId);
    if (!current) return false;
    const next = change(current);
    if (next === current) return true;
    const conversations = sortConversations(this.home.conversations.map((c) => (c === current ? next : c)));
    this.home = { ...this.home, conversations, totalUnread: totalUnread(conversations) };
    this.emit('home');
    this.emit(`conversation:${chatId}`);
    return true;
  }

  removeConversation(chatId: number): void {
    if (this.getConversation(chatId)) {
      const conversations = this.home.conversations.filter((c) => c.chatId !== chatId);
      this.home = { ...this.home, conversations, totalUnread: totalUnread(conversations) };
      this.emit('home');
      this.emit(`conversation:${chatId}`);
    }
  }

  // --- Chats -----------------------------------------------------------------------
  private entry(chatId: number): ChatEntry {
    let entry = this.chats.get(chatId);
    if (!entry) {
      entry = {
        view: EMPTY_VIEW, server: [], pending: [], merged: EMPTY_MESSAGES, keys: EMPTY_KEYS, byKey: new Map(),
        live: new Set(), sealedAt: null, read: {}, delivered: {}, typing: new Map(), typingIds: EMPTY_IDS,
      };
      this.chats.set(chatId, entry);
    }
    return entry;
  }

  hasChat = (chatId: number): boolean => Boolean(this.chats.get(chatId)?.view.info);
  chatIds = (): number[] => [...this.chats.keys()];
  getChat = (chatId: number): ChatView => this.chats.get(chatId)?.view ?? EMPTY_VIEW;
  getMessages = (chatId: number): ChatMessage[] => this.chats.get(chatId)?.merged ?? EMPTY_MESSAGES;
  getMessageKeys = (chatId: number): string[] => this.chats.get(chatId)?.keys ?? EMPTY_KEYS;
  getMessage = (chatId: number, key: string): ChatMessage | null => this.chats.get(chatId)?.byKey.get(key) ?? null;
  getServerMessages = (chatId: number): ChatMessage[] => this.chats.get(chatId)?.server ?? EMPTY_MESSAGES;
  findMessage = (messageId: number): ChatMessage | null => {
    for (const entry of this.chats.values()) {
      const found = entry.server.find((m) => m.id === messageId);
      if (found) return found;
    }
    return null;
  };

  patchChat(chatId: number, patch: Partial<ChatView>): void {
    const entry = this.entry(chatId);
    entry.view = { ...entry.view, ...patch };
    this.emit(`chat:${chatId}`);
  }

  patchInfo(chatId: number, patch: Partial<Pick<ChatInfo, 'pigeon' | 'pinned' | 'disappearingSeconds' | 'settings'>>): void {
    const info = this.chats.get(chatId)?.view.info;
    if (info) this.patchChat(chatId, { info: { ...info, ...patch } as ChatInfo });
  }

  dropChat(chatId: number): void {
    if (!this.chats.delete(chatId)) return;
    for (const topic of ['chat', 'messages', 'keys', 'receipts', 'typing'] as const) this.emit(`${topic}:${chatId}`);
  }

  /** Call right before asking the server for a page: what arrives from now on is newer than that page. */
  beginLoad(chatId: number): void {
    this.entry(chatId).live.clear();
  }

  /** False while messages may be missing between what we hold and what arrives now. */
  isJoined(chatId: number): boolean {
    const entry = this.chats.get(chatId);
    return Boolean(entry?.view.synced) && entry?.sealedAt === null;
  }

  /** Drops history older than `messageId`, when what lies between could not be fetched. */
  trimBefore(chatId: number, messageId: number): void {
    const entry = this.chats.get(chatId);
    if (!entry) return;
    entry.server = entry.server.filter((m) => m.id >= messageId);
    this.patchChat(chatId, { hasMore: true });
    this.rebuild(chatId, entry);
  }

  /**
   * Puts a page from the server (or the cache) in place. The newest page is the truth for the ids it covers.
   * Older history already on screen is kept, unless there is a hole between the two.
   */
  applyChat(state: ChatStateV2, source: 'server' | 'cache'): { gapAfter: number | null } {
    const entry = this.entry(state.chatId);
    const { messages, hasMore, firstUnreadId, ...info } = state;
    const fresh = messages.filter((m) => !isExpired(m)).map((m) => this.withKnownKey(entry, m));
    const first = fresh[0]?.id ?? Infinity;
    const last = fresh[fresh.length - 1]?.id ?? 0;
    const known = entry.server;
    const newestKnown = entry.sealedAt ?? known.filter((m) => !entry.live.has(m.id)).at(-1)?.id ?? 0;
    // Without `info` all we hold are single messages that came in live: no history to join up with.
    const trusted = entry.view.info !== null;
    const gap = trusted && hasMore && fresh.length > 0 && newestKnown > 0 && newestKnown < first;
    const older = trusted ? known.filter((m) => m.id < first && !(gap && m.id > newestKnown)) : [];
    const newer = known.filter((m) => m.id > last && entry.live.has(m.id));
    entry.live.clear();
    if (source === 'server') entry.sealedAt = null;
    for (const m of newer) entry.live.add(m.id);
    entry.server = [...older, ...fresh, ...newer];
    this.requote(entry, fresh);
    entry.view = {
      ...entry.view, info: info as ChatInfo, firstUnreadId, error: null,
      hasMore: older.length > 0 ? entry.view.hasMore : hasMore, synced: source === 'server',
    };
    for (const member of state.members ?? []) {
      this.raise(entry.read, member.user.id, member.readMessageId);
      this.raise(entry.delivered, member.user.id, member.deliveredMessageId);
      if (source === 'server') this.notePresence(member.user);
    }
    if (state.kind === 'direct') {
      this.raise(entry.read, state.partner.id, state.partnerReadMessageId);
      this.raise(entry.delivered, state.partner.id, state.partnerDeliveredMessageId ?? 0);
      if (source === 'server') this.notePresence(state.partner);
    }
    this.rebuild(state.chatId, entry);
    this.emit(`chat:${state.chatId}`);
    this.emit(`receipts:${state.chatId}`);
    return { gapAfter: gap ? newestKnown : null };
  }

  /** Puts the page just before `before` in place. What it no longer contains was deleted meanwhile. */
  applyOlder(chatId: number, page: MessageV2[], before: number, hasMore: boolean): void {
    const entry = this.chats.get(chatId);
    if (!entry) return;
    const from = hasMore ? page[0]?.id ?? before : 0;
    const ids = new Set(page.map((m) => m.id));
    entry.server = entry.server.filter((m) => m.id < from || m.id >= before || ids.has(m.id));
    if ((entry.server[0]?.id ?? before) >= from) this.patchChat(chatId, { hasMore });
    this.upsert(chatId, page, false);
    this.rebuild(chatId, entry);
  }

  /** Adds or replaces messages. `live` marks ones that arrived on their own, outside a page load. */
  upsert(chatId: number, messages: MessageV2[], live = true): void {
    if (messages.length === 0) return;
    const entry = this.entry(chatId);
    const byId = new Map(entry.server.map((m) => [m.id, m]));
    for (const message of messages) {
      if (isExpired(message)) {
        byId.delete(message.id);
        continue;
      }
      if (live && !byId.has(message.id)) entry.live.add(message.id);
      byId.set(message.id, this.withKnownKey(entry, message));
    }
    entry.server = [...byId.values()].sort((a, b) => a.id - b.id);
    this.requote(entry, messages);
    this.rebuild(chatId, entry);
  }

  /** Answers carry a copy of what they quote: it follows when the original is edited or deleted. */
  private requote(entry: ChatEntry, originals: MessageV2[]): void {
    const byId = new Map(originals.map((m) => [m.id, m]));
    const fix = (m: ChatMessage): ChatMessage => {
      const original = m.replyTo ? byId.get(m.replyTo.id) : undefined;
      if (!m.replyTo || !original) return m;
      const { content, sticker, voice, deleted, mediaKind } = replyPreview(original);
      const old = m.replyTo;
      const same = old.content === content && old.sticker === sticker && old.voice === voice && old.deleted === deleted && old.mediaKind === mediaKind;
      return same ? m : { ...m, replyTo: { ...old, content, sticker, voice, deleted, mediaKind } };
    };
    entry.server = entry.server.map(fix);
    entry.pending = entry.pending.map(fix);
  }

  /** Replaces a message only where it is already shown. */
  replace(chatId: number, message: MessageV2): void {
    const entry = this.chats.get(chatId);
    const last = this.getConversation(chatId)?.lastMessage;
    const old = entry?.server.find((m) => m.id === message.id) ?? (last?.id === message.id ? last : null);
    if (old && Date.parse(old.updatedAt) > Date.parse(message.updatedAt)) return;
    if (entry?.server.some((m) => m.id === message.id)) this.upsert(chatId, [message], false);
    const pinned = entry?.view.info?.pinned;
    if (pinned?.id === message.id) this.patchInfo(chatId, { pinned: message.deletedAt ? null : message });
    this.updateConversation(chatId, (c) => (c.lastMessage?.id === message.id ? { ...c, lastMessage: message } : c));
    // Its postcard was taken back: the pigeon turns round at once.
    if (message.deletedAt && old?.postcard && !old.postcard.landed) this.updateConversation(chatId, (c) => ({ ...c, awayUntil: null }));
  }

  removeMessage(chatId: number, messageId: number): void {
    const entry = this.chats.get(chatId);
    if (!entry) return;
    entry.live.delete(messageId);
    if (entry.server.some((m) => m.id === messageId)) {
      const gone = entry.server.find((m) => m.id === messageId) as ChatMessage;
      entry.server = entry.server.filter((m) => m !== gone);
      this.requote(entry, [{ ...gone, content: '', sticker: null, media: null, voice: null, poll: null, deletedAt: new Date().toISOString() }]);
      this.rebuild(chatId, entry);
    }
    if (entry.view.info?.pinned?.id === messageId) this.patchInfo(chatId, { pinned: null });
  }

  /** Disappearing messages vanish on time even with no connection. */
  sweepExpired(now: number = serverNow()): number[] {
    const changed = new Set<number>();
    for (const [chatId, entry] of this.chats) {
      const gone = entry.server.filter((m) => isExpired(m, now));
      if (gone.length === 0) continue;
      entry.server = entry.server.filter((m) => !isExpired(m, now));
      this.requote(entry, gone.map((m) => ({ ...m, content: '', sticker: null, media: null, voice: null, poll: null, deletedAt: m.expiresAt })));
      this.rebuild(chatId, entry);
      const pinned = entry.view.info?.pinned;
      if (pinned && gone.some((m) => m.id === pinned.id)) this.patchInfo(chatId, { pinned: null });
      // The list has its own copy of the last message, with what it quotes.
      const last = entry.server.at(-1);
      if (last?.replyTo && gone.some((m) => m.id === last.replyTo?.id)) this.updateConversation(chatId, (c) => (c.lastMessage?.id === last.id ? { ...c, lastMessage: last } : c));
      changed.add(chatId);
    }
    for (const { chatId, lastMessage } of this.home.conversations) {
      if (!lastMessage || !isExpired(lastMessage, now)) continue;
      const before = this.chats.get(chatId)?.server.at(-1) ?? null;
      this.updateConversation(chatId, (c) => ({ ...c, lastMessage: before }));
      changed.add(chatId);
    }
    return [...changed];
  }

  setPending(chatId: number, entries: OutboxEntry[]): void {
    const entry = this.entry(chatId);
    entry.pending = entries.map((item) => {
      const known = entry.byKey.get(`c${item.clientId}`);
      const next = pendingMessage(item, this.me);
      // Same bubble, same state: keep the object so the row does not render again.
      return known?.pending && known.pending.state === item.state && known.pending.errorCode === item.errorCode
        && known.pending.unsaved === Boolean(item.unsaved)
        && known.media?.url === next.media?.url && known.voice?.url === next.voice?.url ? known : next;
    });
    this.rebuild(chatId, entry);
  }

  /** Swaps a waiting bubble for the real message in one step, keeping its key. */
  confirmSent(chatId: number, clientId: string, message: MessageV2, remaining: OutboxEntry[]): void {
    const entry = this.entry(chatId);
    entry.pending = entry.pending.filter((m) => remaining.some((r) => r.clientId === m.clientId && r.clientId !== clientId));
    this.upsert(chatId, [{ ...message, clientId }]);
    this.noteLastMessage(chatId, message);
  }

  /** Our own message can come back over the socket without its clientId before the HTTP answer does. */
  private withKnownKey(entry: ChatEntry, message: MessageV2): ChatMessage {
    const next = toChatMessage(message);
    const old = entry.server.find((m) => m.id === message.id);
    if (!old) return next;
    // An answer or an undo that comes after newer news.
    if (Date.parse(old.updatedAt) > Date.parse(next.updatedAt)) return old;
    if (!next.clientId && old.clientId) next.clientId = old.clientId;
    // A row keeps the key it was first shown with, unless it must take over a waiting bubble.
    next.key = next.clientId && entry.pending.some((p) => p.clientId === next.clientId) ? `c${next.clientId}` : old.key;
    return JSON.stringify(next) === JSON.stringify(old) ? old : next;
  }

  private rebuild(chatId: number, entry: ChatEntry): void {
    const sent = new Set(entry.server.map((m) => m.clientId).filter(Boolean));
    const merged = [...entry.server, ...entry.pending.filter((m) => !sent.has(m.clientId))];
    const byKey = new Map(merged.map((m) => [m.key, m]));
    const changed = [...byKey].filter(([key, m]) => entry.byKey.get(key) !== m).map(([key]) => key);
    const gone = [...entry.byKey.keys()].filter((key) => !byKey.has(key));
    if (changed.length === 0 && gone.length === 0 && merged.length === entry.merged.length
      && merged.every((m, i) => m === entry.merged[i])) return;
    const keys = merged.map((m) => m.key);
    const sameKeys = keys.length === entry.keys.length && keys.every((key, i) => key === entry.keys[i]);
    entry.merged = merged;
    entry.byKey = byKey;
    if (!sameKeys) entry.keys = keys;
    this.emit(`messages:${chatId}`);
    if (!sameKeys) this.emit(`keys:${chatId}`);
    for (const key of [...changed, ...gone]) this.emit(`message:${chatId}:${key}`);
  }

  noteLastMessage(chatId: number, message: MessageV2, unreadDelta = 0): boolean {
    return this.updateConversation(chatId, (c) => {
      if (c.lastMessage && c.lastMessage.id > message.id) return c;
      const isNew = c.lastMessage?.id !== message.id;
      return {
        ...c, lastMessage: message, lastActivity: message.createdAt,
        unread: Math.max(0, c.unread + (isNew ? unreadDelta : 0)),
        ...(message.postcard && !message.postcard.landed && !message.deletedAt ? { awayUntil: message.postcard.arrivesAt } : {}),
      };
    });
  }

  // --- Receipts --------------------------------------------------------------------
  private raise(marks: Record<number, number>, userId: number, id: number | undefined): boolean {
    if (!id || (marks[userId] ?? 0) >= id) return false;
    marks[userId] = id;
    return true;
  }

  markReceipt(chatId: number, userId: number, kind: 'read' | 'delivered', messageId: number): void {
    this.raiseHomeReceipts(chatId, userId, kind, messageId);
    const entry = this.chats.get(chatId);
    if (!entry) return;
    // Read implies delivered.
    const delivered = this.raise(entry.delivered, userId, messageId);
    const read = kind === 'read' && this.raise(entry.read, userId, messageId);
    if (delivered || read) this.emit(`receipts:${chatId}`);
  }

  /** The list knows direct chats that were never opened. In a group one person says nothing about the others. */
  private raiseHomeReceipts(chatId: number, userId: number, kind: 'read' | 'delivered', messageId: number): void {
    let changed = false;
    this.updateConversation(chatId, (c) => {
      if (c.partner?.id !== userId) return c;
      const now = c.receipts ?? { readMessageId: 0, deliveredMessageId: 0 };
      const next = {
        readMessageId: kind === 'read' ? Math.max(now.readMessageId, messageId) : now.readMessageId,
        deliveredMessageId: Math.max(now.deliveredMessageId, messageId),
      };
      changed = next.readMessageId !== now.readMessageId || next.deliveredMessageId !== now.deliveredMessageId;
      return changed ? { ...c, receipts: next } : c;
    });
    if (changed) this.emit(`receipts:${chatId}`);
  }

  /** Ticks for one of my messages, from the chat list or from the chat, whichever knows more. In groups everybody else must have it. */
  getDelivery = (chatId: number, message: Pick<ChatMessage, 'id' | 'pending'>): DeliveryState => {
    if (message.pending) return message.pending.state;
    const listed = this.getConversation(chatId)?.receipts;
    if (listed && listed.readMessageId >= message.id) return 'read';
    const opened = this.openedDelivery(chatId, message);
    return opened === 'sent' && listed && listed.deliveredMessageId >= message.id ? 'delivered' : opened;
  };

  private openedDelivery(chatId: number, message: Pick<ChatMessage, 'id'>): DeliveryState {
    const entry = this.chats.get(chatId);
    const info = entry?.view.info;
    if (!entry || !info) return 'sent';
    const others = info.kind === 'direct'
      ? [info.partner.id]
      : info.members.map((m) => m.user.id).filter((id) => id !== this.me?.id);
    if (others.length === 0) return 'sent';
    if (others.every((id) => (entry.read[id] ?? 0) >= message.id)) return 'read';
    return others.every((id) => (entry.delivered[id] ?? 0) >= message.id) ? 'delivered' : 'sent';
  }

  /** Who has read a message, for the "message info" sheet. */
  getReaders(chatId: number, messageId: number): number[] {
    const read = this.chats.get(chatId)?.read ?? {};
    return Object.entries(read).filter(([, id]) => id >= messageId).map(([userId]) => Number(userId));
  }

  // --- Typing and presence ------------------------------------------------------------
  getTyping = (chatId: number): number[] => this.chats.get(chatId)?.typingIds ?? EMPTY_IDS;

  setTyping(chatId: number, userId: number, typing: boolean, now: number = Date.now()): void {
    const entry = this.chats.get(chatId) ?? (typing ? this.entry(chatId) : null);
    if (!entry) return;
    if (typing) entry.typing.set(userId, now + TYPING_MS);
    else entry.typing.delete(userId);
    this.sweepTyping(now, chatId);
  }

  sweepTyping(now: number = Date.now(), only?: number): void {
    for (const [chatId, entry] of this.chats) {
      if (only !== undefined && chatId !== only) continue;
      for (const [userId, until] of entry.typing) if (until <= now) entry.typing.delete(userId);
      const ids = [...entry.typing.keys()];
      if (ids.length === entry.typingIds.length && ids.every((id, i) => id === entry.typingIds[i])) continue;
      entry.typingIds = ids.length ? ids : EMPTY_IDS;
      this.emit(`typing:${chatId}`);
    }
  }

  getPresence = (userId: number): Presence => this.presence.get(userId) ?? OFFLINE;
  setPresence(userId: number, next: Presence): void {
    const old = this.getPresence(userId);
    if (old.online === next.online && old.lastSeenAt === next.lastSeenAt) return;
    this.presence.set(userId, next);
    this.emit(`presence:${userId}`);
  }
  private notePresence(user: UserV2): void {
    if (user.online === undefined && user.lastSeenAt === undefined) return;
    this.setPresence(user.id, { online: Boolean(user.online), lastSeenAt: user.lastSeenAt ?? null });
  }

  // --- Nest, drafts, uploads --------------------------------------------------------------
  getNest = (chatId: number): NestPayload | null => this.nests.get(chatId) ?? null;
  setNest(chatId: number, nest: NestPayload): void {
    this.nests.set(chatId, nest);
    this.emit(`nest:${chatId}`);
  }

  getDraft = (chatId: number): Draft => this.drafts.get(chatId) ?? EMPTY_DRAFT;
  setDraft(chatId: number, draft: Draft): void {
    if (draft.text || draft.replyToId) this.drafts.set(chatId, draft);
    else this.drafts.delete(chatId);
    this.emit(`draft:${chatId}`);
  }

  /** Upload progress of a waiting message, 0 to 1. */
  getUpload = (clientId: string): number | null => this.uploads.get(clientId) ?? null;
  setUpload(clientId: string, progress: number | null): void {
    if (progress === null) this.uploads.delete(clientId);
    else this.uploads.set(clientId, progress);
    this.emit(`upload:${clientId}`);
  }
}
