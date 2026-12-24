// Test helpers only: a disk that survives restarts, devices that can die at any step, and a small server that
// follows the rules of apps/server/src/secret.ts. The real one is used in integration.test.ts.
import type { SecretChatInfo, SecretEnvelope } from '@pigeon/shared';
import { processLocks } from './adapters';
import type { Locks, SecretPlatform, SecretTransport } from './platform';

export class Refused extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}
export const offline = () => new Refused('common.network', 0);

export class Disk {
  vault = new Map<string, string>();
  records = new Map<string, string>();
  /** Everything ever written to the database (not the vault), to look for plaintext. */
  written: string[] = [];
}

/** Counts every step that touches disk or network, and dies at the chosen one. */
export class Life {
  steps = 0;
  dead = false;
  constructor(public dieAt = Infinity) {}
  step(): void {
    this.steps += 1;
    if (this.steps > this.dieAt) this.dead = true;
    if (this.dead) throw new Error('process died');
  }
}

export function platformOn(disk: Disk, options: { life?: Life; locks?: Locks; tabs?: SecretPlatform['tabs']; timers?: Array<() => void> } = {}): SecretPlatform {
  const life = options.life ?? new Life();
  const store = (map: Map<string, string>) => ({
    get: async (k: string) => (life.step(), map.get(k) ?? null),
    set: async (k: string, v: string) => {
      life.step();
      map.set(k, v);
      if (map === disk.records) disk.written.push(v);
    },
    remove: async (k: string) => (life.step(), void map.delete(k)),
  });
  return {
    random: (n) => globalThis.crypto.getRandomValues(new Uint8Array(n)),
    now: Date.now,
    vault: store(disk.vault),
    records: {
      ...store(disk.records),
      entries: async (prefix) => (life.step(), [...disk.records].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))),
    },
    locks: options.locks ?? processLocks(),
    tabs: options.tabs,
    later: (_ms, run) => {
      options.timers?.push(run);
      return () => undefined;
    },
  };
}

type Row = { info: Omit<SecretChatInfo, 'partner' | 'requestedByMe' | 'thisDevice'>; requester: number; accepter: number };

export class FakeServer {
  chats = new Map<number, Row>();
  envelopes: SecretEnvelope[] = [];
  names = new Map([[1, 'anna'], [2, 'bruno']]);
  nextId = 1;
  /** Every body ever posted, by sender and counter. */
  posted = new Map<string, Set<string>>();

  private view(row: Row, me: number): SecretChatInfo {
    const other = row.requester === me ? row.accepter : row.requester;
    return {
      ...row.info, partner: { id: other, username: this.names.get(other) } as SecretChatInfo['partner'],
      requestedByMe: row.requester === me, thisDevice: row.requester === me || row.info.accepterKey !== null,
    };
  }

  private row(chatId: number, me: number): Row {
    const row = this.chats.get(chatId);
    if (!row || (row.requester !== me && row.accepter !== me)) throw new Refused('secret.not_found', 404);
    return row;
  }

  private open(chatId: number, me: number): void {
    const { status } = this.row(chatId, me).info;
    if (status === 'closed') throw new Refused('secret.closed', 409);
    if (status === 'pending') throw new Refused('secret.not_accepted', 409);
  }

  as(me: number): SecretTransport {
    return {
      list: async () => ({ chats: [...this.chats.values()].filter((r) => r.requester === me || r.accepter === me).map((r) => this.view(r, me)) }),
      request: async (username, publicKey) => {
        const other = [...this.names].find(([, n]) => n === username)?.[0];
        if (!other || other === me) throw new Refused('secret.user_not_found', 404);
        if ([...this.chats.values()].some((r) => r.info.status !== 'closed' && r.requester === me)) throw new Refused('secret.already_open', 409);
        const chatId = 100 + this.chats.size;
        this.chats.set(chatId, {
          requester: me, accepter: other,
          info: { chatId, status: 'pending', requesterKey: publicKey, accepterKey: null, createdAt: new Date().toISOString() },
        });
        return { chat: this.view(this.chats.get(chatId)!, me) };
      },
      accept: async (chatId, publicKey) => {
        const row = this.row(chatId, me);
        if (row.info.status === 'closed') throw new Refused('secret.closed', 409);
        if (row.info.status === 'accepted') throw new Refused('secret.already_accepted', 409);
        Object.assign(row.info, { status: 'accepted', accepterKey: publicKey });
        return { chat: this.view(row, me) };
      },
      close: async (chatId) => {
        this.row(chatId, me).info.status = 'closed';
        this.envelopes = this.envelopes.filter((e) => e.chatId !== chatId);
      },
      envelopes: async (chatId, after = 0) => {
        this.open(chatId, me);
        const rows = this.envelopes.filter((e) => e.chatId === chatId && e.senderId !== me && e.id > after && e.ciphertext);
        return { envelopes: rows.slice(0, 200).map((e) => ({ ...e })), hasMore: rows.length > 200 };
      },
      send: async (chatId, body) => {
        this.open(chatId, me);
        const slot = `${chatId}:${me}:${body.counter}`;
        this.posted.set(slot, (this.posted.get(slot) ?? new Set()).add(`${body.nonce} ${body.ciphertext}`));
        const same = this.envelopes.find((e) => e.chatId === chatId && e.senderId === me && e.counter === body.counter);
        if (same) {
          if (same.nonce === body.nonce && same.ciphertext === body.ciphertext) return { envelope: same };
          throw new Refused('secret.counter_used', 409);
        }
        const top = Math.max(-1, ...this.envelopes.filter((e) => e.chatId === chatId && e.senderId === me).map((e) => e.counter));
        if (body.counter < top - 200) throw new Refused('secret.counter_used', 409);
        if (body.counter > top + 500) throw new Refused('secret.envelope_invalid', 400);
        const envelope = { id: this.nextId++, chatId, senderId: me, createdAt: '', ...body };
        this.envelopes.push(envelope);
        return { envelope };
      },
      ack: async (chatId, upToId) => {
        this.open(chatId, me);
        for (const e of this.envelopes) if (e.chatId === chatId && e.senderId !== me && e.id <= upToId) Object.assign(e, { nonce: '', ciphertext: '' });
      },
    };
  }
}

/** `before` may throw: the call never arrived. `after` may throw: it did, and the answer was lost. */
export function wire(api: SecretTransport, hooks: { before?: (name: string) => void; after?: (name: string) => void }): SecretTransport {
  return Object.fromEntries(Object.entries(api).map(([name, run]) => [name, async (...args: never[]) => {
    hooks.before?.(name);
    const result = await (run as (...a: never[]) => Promise<unknown>)(...args);
    hooks.after?.(name);
    return result;
  }])) as unknown as SecretTransport;
}
