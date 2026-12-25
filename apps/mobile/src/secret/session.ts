// The saved state of every secret chat on this device, and the only code that moves a chain.
// Rules: (1) a chain is saved before its letter may leave, (2) a received letter is saved before anyone may
// acknowledge it, (3) every change happens under the chat's lock, from what is on disk and never from memory.
import type { SecretChatInfo, SecretEnvelope } from '@pigeon/shared';
import { SecretError } from './errors';
import type { SecretPlatform } from './platform';
import {
  decryptLetter, deriveChains, encryptLetter, ForwardKeys, fromBase64, generateKeyPair, KEY_BYTES, MAX_TEXT_CHARS, openRecord,
  safetyNumber, sealRecord, strongRandom, toBase64, type Letter, type ReceiveChain, type Role, type Sealed,
  type SendChain,
} from './protocol';
import { decodeUtf8, encodeUtf8 } from './utf8';

export type SecretMessage = {
  /** Position in this device's list, not shared with the other side. */
  id: number;
  chatId: number;
  mine: boolean;
  text: string;
  /** The sender's clock, protected by the encryption, but never later than the arrival here. For display. */
  sentAt: number;
  /** This device's clock when the letter was written or arrived here. For sorting. */
  arrivedAt: number;
  state: 'sending' | 'sent' | 'failed' | 'received';
};

/** What the partner was called when the numbers were compared. */
export type VerifiedName = { name: string; username: string };
type Partner = SecretChatInfo['partner'];
export const nameOf = (partner: Partner): VerifiedName => ({ name: partner.displayName || partner.username, username: partner.username });

export type OutboxLetter = { id: number; counter: number; nonce: string; ciphertext: string; text: string; sentAt: number;
  /** False until the first try to post it; missing on letters saved by an older version. */
  tried?: boolean;
};

type SavedChain = { key: string; next: number };
type ChatState = {
  v: 1;
  /** Grows with every save, to notice another tab where locks do not reach. */
  rev: number;
  chatId: number;
  partnerId: number;
  /** requested: waiting for the other key. accepting: our key may or may not have reached the server. */
  phase: 'requested' | 'accepting' | 'open';
  info: SecretChatInfo;
  myPublic: string;
  /** Only while `requested`: erased as soon as the chains exist. */
  mySecret: string | null;
  requesterKey: string;
  accepterKey: string | null;
  send: SavedChain | null;
  receive: (SavedChain & { skipped: Array<[number, string]>; dropped: number }) | null;
  /** Last envelope handled, and last one the server was told about. */
  cursor: number;
  acked: number;
  lastId: number;
  unread: number;
  unreadable: number;
  outbox: OutboxLetter[];
  /** Null while not verified. */
  verifiedAs: VerifiedName | null;
  keysChanged: boolean;
};
type Draft = { publicKey: string; secretKey: string; username: string; createdAt: number };

/** What the manager and the screens may know. Contains no key. */
export type ChatSummary = {
  chatId: number;
  phase: ChatState['phase'];
  info: SecretChatInfo;
  myPublic: string;
  safetyNumber: string | null;
  verifiedAs: VerifiedName | null;
  keysChanged: boolean;
  unread: number;
  missing: number;
  unreadable: number;
  cursor: number;
  acked: number;
  waiting: number;
  last: SecretMessage | null;
};
export type Change = { summary: ChatSummary; messages: SecretMessage[] };

/** A request whose answer never came is forgotten after this long, if the server does not know it either. */
const DRAFT_TTL_MS = 10 * 60_000;

const saveSend = (c: SendChain): SavedChain => ({ key: toBase64(c.key), next: c.next });
const saveReceive = (c: ReceiveChain) => ({
  key: toBase64(c.key), next: c.next, dropped: c.dropped,
  skipped: c.skipped.map(([n, k]) => [n, toBase64(k)] as [number, string]),
});
const loadReceive = (c: NonNullable<ChatState['receive']>): ReceiveChain => ({
  key: fromBase64(c.key), next: c.next, dropped: c.dropped, skipped: c.skipped.map(([n, k]) => [n, fromBase64(k)] as const),
});
const fromOutbox = (chatId: number, o: OutboxLetter, state: 'sending' | 'sent' | 'failed' = 'sending'): SecretMessage =>
  ({ id: o.id, chatId, mine: true, text: o.text, sentAt: o.sentAt, arrivedAt: o.sentAt, state });

/** Keys arrive from the server: accept one spelling of exactly 32 bytes and nothing else. */
function parseKey(value: unknown): Uint8Array {
  let key: Uint8Array;
  try {
    key = fromBase64(value);
  } catch {
    throw new SecretError('secret.key_invalid');
  }
  if (key.length !== KEY_BYTES) throw new SecretError('secret.key_invalid');
  return key;
}

type Open = { state: ChatState; save: () => Promise<void>; seal: (name: string, value: unknown) => Promise<void>; unseal: <T>(name: string) => Promise<T | null> };

export class SecretSessions {
  private dead = false;
  private readonly prefix: string;

  constructor(private readonly platform: SecretPlatform, private readonly myId: number) {
    this.prefix = `secret.${myId}.`;
  }

  // --- Storage --------------------------------------------------------------------------------------------
  /** Whatever a storage engine says stays here: its message could quote a value. */
  private async disk<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch {
      throw new SecretError('secret.storage', true);
    }
  }

  private vaultName = (chatId: number) => `${this.prefix}${chatId}`;
  private stateName = (chatId: number) => `${this.prefix}${chatId}.state`;
  private messagePrefix = (chatId: number) => `${this.prefix}${chatId}.m.`;
  private messageName = (chatId: number, id: number) => `${this.messagePrefix(chatId)}${String(id).padStart(10, '0')}`;
  private draftName = (id: string) => `${this.prefix}draft.${id}`;

  private lock<T>(chatId: number, task: () => Promise<T>): Promise<T> {
    return this.platform.locks.run(`pigeon-${this.prefix}${chatId}`, async () => {
      if (this.dead) throw new SecretError('secret.signed_out');
      return task();
    });
  }

  private unsealRaw<T>(key: Uint8Array, name: string, raw: string): T {
    try {
      return openRecord<T>(key, name, fromBase64(raw));
    } catch {
      throw new SecretError('secret.storage');
    }
  }

  private async key(chatId: number): Promise<Uint8Array | null> {
    const raw = await this.disk(() => this.platform.vault.get(this.vaultName(chatId)));
    return raw === null ? null : fromBase64(raw);
  }

  /** Call under the lock. Null when this device does not hold the chat. */
  private async load(chatId: number): Promise<Open | null> {
    const { records, random } = this.platform;
    const key = await this.key(chatId);
    if (!key) return null;
    const unseal = async <T>(name: string): Promise<T | null> => {
      const raw = await this.disk(() => records.get(name));
      return raw === null ? null : this.unsealRaw<T>(key, name, raw);
    };
    const seal = (name: string, value: unknown) => this.disk(() => records.set(name, toBase64(sealRecord(key, name, value, random))));
    const name = this.stateName(chatId);
    const state = await unseal<ChatState>(name);
    if (!state) return null;
    const save = async () => {
      const onDisk = await unseal<ChatState>(name);
      if (onDisk?.rev !== state.rev) throw new SecretError('secret.busy', true);
      state.rev += 1;
      await seal(name, state);
    };
    return { state, save, seal, unseal };
  }

  private async mustLoad(chatId: number): Promise<Open> {
    const open = await this.load(chatId);
    if (!open) throw new SecretError('secret.keys_lost');
    return open;
  }

  /** The vault key is written last: until it exists the chat does not, and a crash leaves only unreadable bytes. */
  private async create(state: ChatState): Promise<void> {
    const { chatId } = state;
    if (await this.key(chatId)) throw new SecretError('secret.storage');
    const key = strongRandom(this.platform.random, KEY_BYTES);
    const name = this.stateName(chatId);
    await this.disk(() => this.platform.records.set(name, toBase64(sealRecord(key, name, state, this.platform.random))));
    await this.disk(() => this.platform.vault.set(this.vaultName(chatId), toBase64(key)));
    if (this.dead) { // a logout passed by while this was being written
      await this.erase(chatId);
      throw new SecretError('secret.signed_out');
    }
  }

  private async summarise({ state, unseal }: Open): Promise<ChatSummary> {
    const queued = state.outbox.find((o) => o.id === state.lastId);
    const last = queued
      ? fromOutbox(state.chatId, queued)
      : state.lastId > 0 ? await unseal<SecretMessage>(this.messageName(state.chatId, state.lastId)) : null;
    return {
      chatId: state.chatId, phase: state.phase, info: state.info, myPublic: state.myPublic,
      safetyNumber: state.accepterKey ? safetyNumber(fromBase64(state.requesterKey), fromBase64(state.accepterKey)) : null,
      verifiedAs: state.verifiedAs, keysChanged: state.keysChanged, unread: state.unread, unreadable: state.unreadable,
      missing: state.receive ? state.receive.skipped.length + state.receive.dropped : 0,
      cursor: state.cursor, acked: state.acked, waiting: state.outbox.length, last,
    };
  }

  private newState(info: SecretChatInfo, role: Role, myPublic: string): ChatState {
    return {
      v: 1, rev: 0, chatId: info.chatId, partnerId: info.partner.id, phase: role === 'requester' ? 'requested' : 'accepting',
      info, myPublic, mySecret: null, requesterKey: info.requesterKey, accepterKey: null, send: null, receive: null,
      cursor: 0, acked: 0, lastId: 0, unread: 0, unreadable: 0, outbox: [], verifiedAs: null, keysChanged: false,
    };
  }

  // --- Reading --------------------------------------------------------------------------------------------
  async chatIds(): Promise<number[]> {
    const all = await this.disk(() => this.platform.records.entries(this.prefix));
    return all.flatMap(([name]) => {
      const match = /^(\d+)\.state$/.exec(name.slice(this.prefix.length));
      return match ? [Number(match[1])] : [];
    });
  }

  /** Throws `secret.storage` when this device cannot really save: full disk, or a database that did not open. */
  async probe(): Promise<void> {
    const name = `${this.prefix}probe`;
    await this.platform.locks.run(`pigeon-${name}`, async () => {
      await this.disk(() => this.platform.records.set(name, 'probe'));
      await this.disk(() => this.platform.records.remove(name));
    });
  }

  /** Clears what an interrupted creation or closing left: records whose key does not exist are unreadable. */
  sweep(chatId: number): Promise<void> {
    return this.lock(chatId, async () => {
      if (!(await this.key(chatId))) await this.erase(chatId);
    });
  }

  summary(chatId: number): Promise<ChatSummary | null> {
    return this.lock(chatId, async () => {
      const open = await this.load(chatId);
      return open && this.summarise(open);
    });
  }

  messages(chatId: number): Promise<SecretMessage[]> {
    return this.lock(chatId, async () => {
      const open = await this.load(chatId);
      const key = await this.key(chatId);
      if (!open || !key) return [];
      const rows = await this.disk(() => this.platform.records.entries(this.messagePrefix(chatId)));
      const saved = rows.map(([name, raw]) => this.unsealRaw<SecretMessage>(key, name, raw))
        // A higher id is a letter saved just before a crash. It was not acknowledged, so it comes again.
        .filter((m) => m.id <= open.state.lastId && !open.state.outbox.some((o) => o.id === m.id));
      return [...saved, ...open.state.outbox.map((o) => fromOutbox(chatId, o))].sort((a, b) => a.id - b.id);
    });
  }

  // --- Opening --------------------------------------------------------------------------------------------
  private draftLock = <T>(task: () => Promise<T>) => this.platform.locks.run(`pigeon-${this.prefix}drafts`, task);

  /** Saved before the request is sent, so a chat the server created is never left without its key. */
  createDraft(username: string): Promise<string> {
    const { random, now, vault, records } = this.platform;
    return this.draftLock(async () => {
      if (this.dead) throw new SecretError('secret.signed_out');
      const pair = generateKeyPair(random);
      const publicKey = toBase64(pair.publicKey);
      const id = Array.from(strongRandom(random, 8), (b) => b.toString(16).padStart(2, '0')).join('');
      const draft: Draft = { publicKey, secretKey: toBase64(pair.secretKey), username, createdAt: now() };
      pair.secretKey.fill(0);
      // The record only says that the draft exists; the key itself is in the vault.
      await this.disk(() => records.set(this.draftName(id), 'draft'));
      await this.disk(() => vault.set(this.draftName(id), JSON.stringify(draft)));
      return publicKey;
    });
  }

  private async drafts(): Promise<Array<{ id: string; draft: Draft | null }>> {
    const prefix = this.draftName('');
    const rows = await this.disk(() => this.platform.records.entries(prefix));
    return Promise.all(rows.map(async ([name]) => {
      const raw = await this.disk(() => this.platform.vault.get(name));
      return { id: name.slice(prefix.length), draft: raw ? (JSON.parse(raw) as Draft) : null };
    }));
  }

  private async removeDraft(id: string): Promise<void> {
    await this.disk(() => this.platform.vault.remove(this.draftName(id)));
    await this.disk(() => this.platform.records.remove(this.draftName(id)));
  }

  dropDraft(publicKey: string): Promise<void> {
    return this.draftLock(async () => {
      for (const { id, draft } of await this.drafts()) if (draft?.publicKey === publicKey) await this.removeDraft(id);
    });
  }

  dropOldDrafts(): Promise<void> {
    return this.draftLock(async () => {
      for (const { id, draft } of await this.drafts()) {
        if (!draft || draft.createdAt < this.platform.now() - DRAFT_TTL_MS) await this.removeDraft(id);
      }
    });
  }

  /** Prepares our half of an accepted chat. Asking twice gives the same key, so a retry is safe. */
  prepareAccept(info: SecretChatInfo): Promise<string> {
    return this.lock(info.chatId, async () => {
      const known = await this.load(info.chatId);
      if (known) {
        if (known.state.requesterKey !== info.requesterKey) throw new SecretError('secret.keys_changed');
        return known.state.myPublic;
      }
      const theirs = parseKey(info.requesterKey);
      const pair = generateKeyPair(this.platform.random);
      const chains = deriveChains('accepter', pair, theirs, info.chatId);
      pair.secretKey.fill(0); // never stored: the chains are all this side needs
      const state = this.newState(info, 'accepter', toBase64(pair.publicKey));
      state.accepterKey = state.myPublic;
      state.send = saveSend(chains.send);
      state.receive = saveReceive(chains.receive);
      await this.create(state);
      return state.myPublic;
    });
  }

  /**
   * Compares what the server says with what this device knows. Keys are taken once and never replaced:
   * if they differ later, the chat is flagged, loses its verified mark and stops sending.
   */
  applyInfo(info: SecretChatInfo): Promise<ChatSummary | 'other_device' | null> {
    return this.lock(info.chatId, async () => {
      const known = (await this.load(info.chatId)) ?? (await this.adoptDraft(info));
      if (!known) return null;
      const { state, save } = known;
      const before = JSON.stringify(state);
      // Our own copy of the keys is the one that counts.
      state.info = { ...info, requesterKey: state.requesterKey, thisDevice: true };

      const otherPartner = info.partner.id !== state.partnerId;
      if (otherPartner || info.requesterKey !== state.requesterKey) {
        state.keysChanged = true;
      } else if (state.phase === 'requested' && info.accepterKey) {
        try {
          const pair = { publicKey: fromBase64(state.myPublic), secretKey: fromBase64(state.mySecret) };
          const chains = deriveChains('requester', pair, parseKey(info.accepterKey), state.chatId);
          pair.secretKey.fill(0);
          Object.assign(state, {
            phase: 'open', mySecret: null, accepterKey: info.accepterKey,
            send: saveSend(chains.send), receive: saveReceive(chains.receive),
          } satisfies Partial<ChatState>);
        } catch (err) {
          if (!(err instanceof SecretError)) throw err;
          state.keysChanged = true; // a key nobody honest would send
        }
      } else if (state.phase === 'accepting' && info.accepterKey) {
        // Another device of this account was faster: our half was never used.
        if (info.accepterKey !== state.accepterKey) return 'other_device';
        state.phase = 'open';
      } else if (state.phase === 'open' && info.accepterKey && info.accepterKey !== state.accepterKey) {
        // Null is only an answer older than the acceptance.
        state.keysChanged = true;
      }
      if (state.keysChanged) state.verifiedAs = null;
      state.info.accepterKey = state.accepterKey;
      if (JSON.stringify(state) !== before) await save();
      return this.summarise(known);
    });
  }

  private async adoptDraft(info: SecretChatInfo): Promise<Open | null> {
    if (!info.requestedByMe || info.status === 'closed') return null;
    const match = (await this.drafts()).find(({ draft }) => draft?.publicKey === info.requesterKey);
    if (!match?.draft) return null;
    const state = this.newState(info, 'requester', match.draft.publicKey);
    state.mySecret = match.draft.secretKey;
    await this.create(state);
    await this.removeDraft(match.id);
    return this.load(info.chatId);
  }

  // --- Letters --------------------------------------------------------------------------------------------
  /** Encrypts and saves. When this resolves the counter is spent and the envelope is fixed for good. */
  write(chatId: number, input: string): Promise<Change> {
    return this.lock(chatId, async () => this.writeIn(await this.mustLoad(chatId), input));
  }

  /** Writes a failed letter again under a new key, and removes the failed one. Null if it is not there. */
  rewrite(chatId: number, id: number): Promise<Change | null> {
    return this.lock(chatId, async () => {
      const open = await this.mustLoad(chatId);
      const failed = await open.unseal<SecretMessage>(this.messageName(chatId, id));
      if (failed?.state !== 'failed') return null;
      const change = await this.writeIn(open, failed.text);
      await this.disk(() => this.platform.records.remove(this.messageName(chatId, id)));
      return change;
    });
  }

  private async writeIn(open: Open, rawText: string): Promise<Change> {
    const { state, save } = open;
    const { chatId } = state;
    if (state.keysChanged) throw new SecretError('secret.keys_changed');
    if (state.phase !== 'open' || !state.send) throw new SecretError('secret.not_accepted');
    if (!rawText.trim()) throw new SecretError('secret.empty');
    if ([...rawText].length > MAX_TEXT_CHARS) throw new SecretError('secret.too_long');
    const text = decodeUtf8(encodeUtf8(rawText)); // exactly what they will read
    const sentAt = this.platform.now();
    const chain = { key: fromBase64(state.send.key), next: state.send.next };
    const out = encryptLetter(chain, { chatId, senderId: this.myId }, { text, sentAt }, this.platform.random);
    state.send = saveSend(out.chain);
    state.lastId += 1;
    const letter: OutboxLetter = {
      id: state.lastId, counter: out.sealed.counter, nonce: toBase64(out.sealed.nonce),
      ciphertext: toBase64(out.sealed.ciphertext), text, sentAt, tried: false,
    };
    state.outbox.push(letter);
    await save();
    return { summary: await this.summarise(open), messages: [fromOutbox(chatId, letter)] };
  }

  nextLetter(chatId: number): Promise<OutboxLetter | null> {
    return this.lock(chatId, async () => {
      const open = await this.load(chatId);
      return open && !open.state.keysChanged ? open.state.outbox[0] ?? null : null;
    });
  }

  /** The server took the letter, or refused it for good. */
  settle(chatId: number, id: number, result: 'sent' | 'failed'): Promise<Change | null> {
    return this.lock(chatId, async () => {
      const open = await this.load(chatId);
      const letter = open?.state.outbox.find((o) => o.id === id);
      if (!open || !letter) return null;
      const message = fromOutbox(chatId, letter, result);
      await open.seal(this.messageName(chatId, id), message);
      open.state.outbox = open.state.outbox.filter((o) => o !== letter);
      await open.save();
      return { summary: await this.summarise(open), messages: [message] };
    });
  }

  /**
   * Saves the letters, then the chain. Only after this resolves may the caller acknowledge `summary.cursor`.
   * It does not pause, so pass a few letters at a time, with the same `ahead`.
   */
  receive(chatId: number, envelopes: SecretEnvelope[], ahead: ForwardKeys): Promise<Change | null> {
    return this.lock(chatId, async () => {
      const open = await this.load(chatId);
      if (!open?.state.receive) return null;
      const { state, save, seal } = open;
      let chain = loadReceive(open.state.receive);
      const messages: SecretMessage[] = [];
      for (const envelope of [...envelopes].sort((a, b) => a.id - b.id)) {
        if (!Number.isSafeInteger(envelope.id) || envelope.id <= state.cursor) continue;
        try {
          // The key would already refuse a letter from elsewhere; this also refuses a mislabelled one.
          if (envelope.chatId !== chatId || envelope.senderId !== state.partnerId) throw new SecretError('secret.malformed');
          const sealed: Sealed = { counter: envelope.counter, nonce: fromBase64(envelope.nonce), ciphertext: fromBase64(envelope.ciphertext) };
          const out: { chain: ReceiveChain; letter: Letter } = decryptLetter(chain, { chatId, senderId: state.partnerId }, sealed, ahead);
          chain = out.chain;
          state.lastId += 1;
          const arrivedAt = this.platform.now();
          const sentAt = Math.min(out.letter.sentAt, arrivedAt); // nothing is written after it arrived
          messages.push({ id: state.lastId, chatId, mine: false, text: out.letter.text, sentAt, arrivedAt, state: 'received' });
        } catch (err) {
          if (!(err instanceof SecretError)) throw err;
          // It will never open, however often it is fetched. A replay is harmless; the rest is worth telling.
          if (err.code !== 'secret.replayed') state.unreadable += 1;
        }
        state.cursor = envelope.id;
      }
      state.receive = saveReceive(chain);
      state.unread += messages.length;
      for (const message of messages) await seal(this.messageName(chatId, message.id), message);
      await save();
      return { summary: await this.summarise(open), messages };
    });
  }

  private edit(chatId: number, change: (state: ChatState) => void): Promise<ChatSummary | null> {
    return this.lock(chatId, async () => {
      const open = await this.load(chatId);
      if (!open) return null;
      const before = JSON.stringify(open.state);
      change(open.state);
      if (JSON.stringify(open.state) !== before) await open.save();
      return this.summarise(open);
    });
  }

  acknowledged = (chatId: number, upToId: number) => this.edit(chatId, (s) => {
    s.acked = Math.max(s.acked, upToId);
  });

  markTried = (chatId: number, id: number) => this.edit(chatId, (s) => {
    const letter = s.outbox.find((o) => o.id === id);
    if (letter) letter.tried = true;
  });

  markRead = (chatId: number) => this.edit(chatId, (s) => {
    s.unread = 0;
  });

  /** `partner` is who the screen showed while the numbers were compared; null takes the mark away. */
  setVerified = (chatId: number, partner: Partner | null) => this.edit(chatId, (s) => {
    if (partner && s.keysChanged) throw new SecretError('secret.keys_changed');
    if (partner && s.phase !== 'open') throw new SecretError('secret.not_accepted');
    s.verifiedAs = partner && nameOf(partner);
  });

  // --- Destroying -----------------------------------------------------------------------------------------
  /** The key goes first: from then on the rest is unreadable, even if removing it fails half way. */
  private async erase(chatId: number): Promise<void> {
    await this.disk(() => this.platform.vault.remove(this.vaultName(chatId)));
    for (const [name] of await this.disk(() => this.platform.records.entries(`${this.prefix}${chatId}.`))) {
      await this.disk(() => this.platform.records.remove(name));
    }
  }

  destroy(chatId: number): Promise<void> {
    return this.lock(chatId, () => this.erase(chatId));
  }

  /**
   * Logout. Every key goes before the first record: the app may be closed at any moment, and records take long.
   * Tries everything before reporting a failure, and refuses all work from now on.
   */
  async destroyAll(): Promise<void> {
    this.dead = true;
    let failure: unknown = null;
    const attempt = async (run: () => Promise<unknown>) => {
      try {
        await run();
      } catch (err) {
        failure ??= err;
      }
    };
    const ids = await this.chatIds().catch((err) => ((failure = err), []));
    const each = (work: (chatId: number) => Promise<void>) => Promise.all(ids.map((chatId) =>
      attempt(() => this.platform.locks.run(`pigeon-${this.prefix}${chatId}`, () => work(chatId)))));
    await each((chatId) => this.disk(() => this.platform.vault.remove(this.vaultName(chatId))));
    await attempt(() => this.draftLock(async () => {
      for (const { id } of await this.drafts()) await this.removeDraft(id);
    }));
    await each((chatId) => this.erase(chatId));
    await attempt(async () => {
      for (const [name] of await this.disk(() => this.platform.records.entries(this.prefix))) {
        await this.disk(() => this.platform.records.remove(name));
      }
    });
    if (failure) throw failure;
  }

  // --- Closings the server has not heard about yet ----------------------------------------------------------
  private closingName = (chatId: number) => `${this.prefix}closing.${chatId}`;
  async closings(): Promise<number[]> {
    const prefix = `${this.prefix}closing.`;
    return (await this.disk(() => this.platform.records.entries(prefix))).map(([name]) => Number(name.slice(prefix.length)));
  }
  rememberClosing = (chatId: number) => this.disk(() => this.platform.records.set(this.closingName(chatId), 'closing'));
  forgetClosing = (chatId: number) => this.disk(() => this.platform.records.remove(this.closingName(chatId)));
}
